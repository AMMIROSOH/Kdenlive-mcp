import { randomUUID } from 'node:crypto';

import type {
  ProjectEventBus,
  StudioChatMessage,
  StudioChatTarget,
} from './studio-events.js';

export interface StudioWaitResult {
  readonly messages: readonly StudioChatMessage[];
  readonly revision: {
    readonly projectId: string;
    readonly revision: number;
    readonly operation: string;
  } | null;
  readonly timedOut: boolean;
}

interface MutableMessage {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly text: string;
  readonly projectId: string | null;
  readonly target: StudioChatTarget | null;
  readonly createdAt: string;
  deliveredToAgent: boolean;
}

function targetContext(
  target: StudioChatTarget | null,
  projectId: string | null,
): string | null {
  if (target === null) return null;
  const scope = projectId === null ? '' : ` in project ${projectId}`;
  if (target.kind === 'clip' && target.clipId !== null)
    return `Viewer pointer${scope}: clip "${target.label}" (clipId ${target.clipId}) at ${target.timecode} (frame ${String(target.frame)}).`;
  return `Viewer pointer${scope}: frame ${String(target.frame)} at ${target.timecode}.`;
}

function toPublic(message: MutableMessage): StudioChatMessage {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    projectId: message.projectId,
    target: message.target,
    context: targetContext(message.target, message.projectId),
    createdAt: message.createdAt,
    deliveredToAgent: message.deliveredToAgent,
  };
}

export class StudioMailbox {
  readonly #bus: ProjectEventBus;
  readonly #history: MutableMessage[] = [];
  #pending: MutableMessage[] = [];
  readonly #waiters = new Set<() => void>();
  #closed = false;

  constructor(bus: ProjectEventBus) {
    this.#bus = bus;
  }

  close(): void {
    this.#closed = true;
    for (const wake of [...this.#waiters]) wake();
    this.#waiters.clear();
  }

  #record(message: MutableMessage): StudioChatMessage {
    this.#history.push(message);
    if (this.#history.length > 200)
      this.#history.splice(0, this.#history.length - 200);
    const publicMessage = toPublic(message);
    this.#bus.publishChat(publicMessage);
    return publicMessage;
  }

  postUserMessage(input: {
    readonly text: string;
    readonly projectId?: string | null;
    readonly target?: StudioChatTarget | null;
  }): StudioChatMessage {
    const text = input.text.trim();
    if (text.length === 0) throw new Error('Chat message cannot be empty');
    if (text.length > 4000)
      throw new RangeError('Chat message exceeds 4000 characters');
    const message: MutableMessage = {
      id: randomUUID(),
      role: 'user',
      text,
      projectId: input.projectId ?? null,
      target: input.target ?? null,
      createdAt: new Date().toISOString(),
      deliveredToAgent: false,
    };
    this.#pending.push(message);
    const publicMessage = this.#record(message);
    for (const wake of [...this.#waiters]) wake();
    return publicMessage;
  }

  agentSay(input: {
    readonly text: string;
    readonly projectId?: string | null;
  }): StudioChatMessage {
    const text = input.text.trim();
    if (text.length === 0) throw new Error('Chat message cannot be empty');
    if (text.length > 4000)
      throw new RangeError('Chat message exceeds 4000 characters');
    return this.#record({
      id: randomUUID(),
      role: 'agent',
      text,
      projectId: input.projectId ?? null,
      target: null,
      createdAt: new Date().toISOString(),
      deliveredToAgent: true,
    });
  }

  history(): readonly StudioChatMessage[] {
    return this.#history.map(toPublic);
  }

  #matches(message: MutableMessage, projectId: string | undefined): boolean {
    return (
      projectId === undefined ||
      message.projectId === null ||
      message.projectId === projectId
    );
  }

  #takePending(projectId: string | undefined): StudioChatMessage[] {
    const due = this.#pending.filter((message) =>
      this.#matches(message, projectId),
    );
    if (due.length === 0) return [];
    this.#pending = this.#pending.filter((message) => !due.includes(message));
    for (const message of due) message.deliveredToAgent = true;
    return due.map(toPublic);
  }

  #pendingCount(projectId: string | undefined): number {
    return this.#pending.filter((message) => this.#matches(message, projectId))
      .length;
  }

  async wait(input: {
    readonly projectId?: string;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<StudioWaitResult> {
    const timeoutMs = Math.min(
      180_000,
      Math.max(10, input.timeoutMs ?? 50_000),
    );
    if (input.signal?.aborted)
      return { messages: [], revision: null, timedOut: true };
    const due = this.#takePending(input.projectId);
    if (due.length > 0)
      return { messages: due, revision: null, timedOut: false };
    if (this.#closed) return { messages: [], revision: null, timedOut: true };

    return await new Promise<StudioWaitResult>((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      let unsubscribe: (() => void) | undefined;
      const finish = (result: StudioWaitResult): void => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        unsubscribe?.();
        input.signal?.removeEventListener('abort', onAbort);
        this.#waiters.delete(onMessage);
        resolve(result);
      };
      const onAbort = (): void => {
        finish({ messages: [], revision: null, timedOut: true });
      };
      const onMessage = (): void => {
        if (input.signal?.aborted) {
          finish({ messages: [], revision: null, timedOut: true });
          return;
        }
        const messages = this.#takePending(input.projectId);
        if (messages.length > 0)
          finish({ messages, revision: null, timedOut: false });
        else if (this.#closed)
          finish({ messages: [], revision: null, timedOut: true });
      };
      if (this.#pendingCount(input.projectId) > 0) {
        const messages = this.#takePending(input.projectId);
        finish({ messages, revision: null, timedOut: false });
        return;
      }
      this.#waiters.add(onMessage);
      input.signal?.addEventListener('abort', onAbort, { once: true });
      unsubscribe = this.#bus.subscribe((event) => {
        if (
          event.type === 'revision' &&
          (input.projectId === undefined || event.projectId === input.projectId)
        ) {
          if (this.#pendingCount(input.projectId) > 0) return;
          finish({
            messages: [],
            revision: {
              projectId: event.projectId,
              revision: event.revision,
              operation: event.operation,
            },
            timedOut: false,
          });
        }
      });
      timer = setTimeout(() => {
        finish({ messages: [], revision: null, timedOut: true });
      }, timeoutMs);
      timer.unref();
    });
  }
}
