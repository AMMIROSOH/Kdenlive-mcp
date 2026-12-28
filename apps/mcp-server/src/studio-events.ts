import { randomUUID } from 'node:crypto';

import {
  buildStudioSnapshot,
  diffStudioSnapshots,
  type Project,
  type StudioChip,
  type StudioDiff,
  type StudioSnapshot,
} from '@kdenlive-mcp/project-core';

export interface StudioPresence {
  readonly active: boolean;
  readonly text: string;
  readonly tool: string | null;
  readonly since: string | null;
}

export interface StudioChatTarget {
  readonly kind: 'clip' | 'frame';
  readonly clipId: string | null;
  readonly frame: number;
  readonly timecode: string;
  readonly label: string;
}

export interface StudioChatMessage {
  readonly id: string;
  readonly role: 'user' | 'agent';
  readonly text: string;
  readonly projectId: string | null;
  readonly target: StudioChatTarget | null;
  readonly context: string | null;
  readonly createdAt: string;
  readonly deliveredToAgent: boolean;
}

export interface StudioJobView {
  readonly id: string;
  readonly projectId: string | null;
  readonly kind: 'preview' | 'export';
  readonly status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly progress: number;
  readonly error: string | null;
  readonly outputName: string;
  readonly verify: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StudioToolCall {
  readonly id: string;
  readonly tool: string;
  readonly description: string;
  readonly presenceText: string;
  readonly projectId: string | null;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly ok: boolean | null;
  readonly revision: number | null;
  readonly error: string | null;
}

export interface StudioRevisionRecord {
  readonly projectId: string;
  readonly revision: number;
  readonly operation: string;
  readonly diff: StudioDiff;
  readonly at: string;
}

export interface StudioActivityEntry {
  readonly id: string;
  readonly tool: string;
  readonly description: string;
  readonly presenceText: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly status: 'running' | 'succeeded' | 'failed';
  readonly revision: number | null;
  readonly projectId: string | null;
  readonly error: string | null;
  readonly summary: string | null;
  readonly chips: readonly StudioChip[];
  readonly gesture: string | null;
}

export type StudioServerEvent =
  | {
      readonly type: 'revision';
      readonly at: string;
      readonly projectId: string;
      readonly revision: number;
      readonly operation: string;
      readonly snapshot: StudioSnapshot;
      readonly diff: StudioDiff;
    }
  | {
      readonly type: 'project';
      readonly at: string;
      readonly projectId: string;
      readonly action: 'opened' | 'created';
      readonly snapshot: StudioSnapshot;
    }
  | {
      readonly type: 'tool';
      readonly at: string;
      readonly call: StudioToolCall;
    }
  | { readonly type: 'job'; readonly at: string; readonly job: StudioJobView }
  | {
      readonly type: 'chat';
      readonly at: string;
      readonly message: StudioChatMessage;
    }
  | {
      readonly type: 'presence';
      readonly at: string;
      readonly presence: StudioPresence;
    };

function inputRecord(input: unknown): Record<string, unknown> {
  return typeof input === 'object' && input !== null
    ? (input as Record<string, unknown>)
    : {};
}

function countOf(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function shortId(value: unknown): string {
  return typeof value === 'string' && value.length > 0
    ? value.slice(0, 8)
    : 'clip';
}

function trackKind(value: unknown): string {
  return value === 'audio' ? 'audio' : 'video';
}

const TOOL_PHRASES: Readonly<
  Record<string, { readonly activity: string; readonly presence: string }>
> = {
  timeline_add_track: { activity: 'Added a track', presence: 'adding a track' },
  timeline_add_clips: { activity: 'Added clips', presence: 'adding clips' },
  timeline_move_clips: { activity: 'Moved clips', presence: 'moving clips' },
  timeline_remove_clips: {
    activity: 'Removed clips',
    presence: 'removing clips',
  },
  timeline_split_clip: {
    activity: 'Split a clip',
    presence: 'splitting a clip',
  },
  timeline_trim_clip: {
    activity: 'Trimmed a clip',
    presence: 'trimming a clip',
  },
  timeline_slip_clip: {
    activity: 'Slipped clip source',
    presence: 'slipping clip source',
  },
  timeline_set_speed: {
    activity: 'Changed clip speed',
    presence: 'changing clip speed',
  },
  timeline_ripple_delete: {
    activity: 'Ripple-deleted a range',
    presence: 'ripple-deleting a range',
  },
  clip_set_properties: {
    activity: 'Adjusted clip properties',
    presence: 'adjusting clip properties',
  },
  clip_set_keyframes: {
    activity: 'Updated keyframes',
    presence: 'updating keyframes',
  },
  clip_set_effects: {
    activity: 'Updated effects',
    presence: 'updating effects',
  },
  transition_edit: {
    activity: 'Edited a transition',
    presence: 'editing a transition',
  },
  text_edit: {
    activity: 'Edited text overlays',
    presence: 'editing text overlays',
  },
  caption_edit: { activity: 'Edited captions', presence: 'editing captions' },
  caption_generate: {
    activity: 'Generated captions',
    presence: 'generating captions',
  },
  marker_edit: { activity: 'Edited markers', presence: 'editing markers' },
  project_create: {
    activity: 'Created the project',
    presence: 'creating the project',
  },
  project_open: {
    activity: 'Opened the project',
    presence: 'opening the project',
  },
  project_validate: {
    activity: 'Validated the project',
    presence: 'validating the project',
  },
  project_checkpoint: {
    activity: 'Saved a checkpoint',
    presence: 'saving a checkpoint',
  },
  project_checkpoint_restore: {
    activity: 'Restored a checkpoint',
    presence: 'restoring a checkpoint',
  },
  project_undo: {
    activity: 'Undid the last edit',
    presence: 'undoing the last edit',
  },
  project_redo: { activity: 'Redid the edit', presence: 'redoing the edit' },
  media_import: { activity: 'Imported media', presence: 'importing media' },
  media_list: { activity: 'Listed media', presence: 'listing media' },
  media_inspect: { activity: 'Inspected media', presence: 'inspecting media' },
  timeline_query: {
    activity: 'Inspected the timeline',
    presence: 'inspecting the timeline',
  },
  preview_submit: {
    activity: 'Requested a preview',
    presence: 'requesting a preview',
  },
  preview_inspect: {
    activity: 'Built a preview',
    presence: 'building a preview',
  },
  render_submit: {
    activity: 'Submitted an export',
    presence: 'submitting an export',
  },
  job_get: { activity: 'Checked a job', presence: 'checking a job' },
  job_list: { activity: 'Listed jobs', presence: 'listing jobs' },
  job_cancel: { activity: 'Cancelled a job', presence: 'cancelling a job' },
  job_verify: {
    activity: 'Verified an export',
    presence: 'verifying an export',
  },
  interchange_export: {
    activity: 'Exported the timeline',
    presence: 'exporting the timeline',
  },
  interchange_import_plan: {
    activity: 'Prepared an import plan',
    presence: 'preparing an import plan',
  },
  interchange_import_apply: {
    activity: 'Applied an import plan',
    presence: 'applying an import plan',
  },
  studio_say: { activity: 'Replied in chat', presence: 'replying in chat' },
  studio_status: { activity: 'Updated status', presence: 'updating status' },
};

function detailFor(tool: string, input: Record<string, unknown>): string {
  switch (tool) {
    case 'timeline_trim_clip':
    case 'timeline_split_clip':
    case 'timeline_slip_clip':
    case 'timeline_set_speed':
    case 'clip_set_effects':
      return `clip ${shortId(input.clipId)}`;
    case 'timeline_move_clips':
    case 'timeline_remove_clips':
      return `${String(countOf(input.clipIds))} clip(s)`;
    case 'timeline_add_clips':
      return `${String(countOf(input.requests))} clip(s)`;
    case 'timeline_add_track':
      return `${trackKind(input.kind)} track`;
    case 'clip_set_properties':
    case 'clip_set_keyframes':
      return `${String(countOf(input.updates))} clip(s)`;
    case 'transition_edit':
      return `${String(input.action ?? 'edit')} transition`;
    case 'marker_edit':
    case 'caption_edit':
    case 'text_edit':
      return `${String(input.action ?? 'edit')} ${tool.split('_')[0] ?? 'item'}(s)`;
    default:
      return '';
  }
}

export function describeToolActivity(tool: string, input: unknown): string {
  const record = inputRecord(input);
  const phrase = TOOL_PHRASES[tool];
  const base = phrase?.activity ?? tool.replaceAll('_', ' ');
  const detail = detailFor(tool, record);
  return detail === '' ? base : `${base} (${detail})`;
}

export function describeToolPresence(tool: string, input: unknown): string {
  const record = inputRecord(input);
  const phrase = TOOL_PHRASES[tool];
  const base = phrase?.presence ?? `working on ${tool.replaceAll('_', ' ')}`;
  const detail = detailFor(tool, record);
  return detail === '' ? base : `${base} ${detail}`;
}

export interface StudioStatePayload {
  readonly serverTime: string;
  readonly projects: readonly {
    readonly id: string;
    readonly name: string;
    readonly revision: number;
    readonly updatedAt: string;
  }[];
  readonly selectedProjectId: string | null;
  readonly snapshot: StudioSnapshot | null;
  readonly latestDiff: StudioDiff | null;
  readonly revisions: readonly {
    readonly revision: number;
    readonly operation: string;
    readonly at: string;
    readonly summary: string;
  }[];
  readonly activity: readonly StudioActivityEntry[];
  readonly jobs: readonly StudioJobView[];
  readonly presence: StudioPresence;
}

export class ProjectEventBus {
  readonly #subscribers = new Set<(event: StudioServerEvent) => void>();
  readonly #snapshots = new Map<string, StudioSnapshot>();
  readonly #revisions = new Map<string, StudioRevisionRecord[]>();
  readonly #activity = new Map<string, StudioToolCall>();
  readonly #specialCalls = new Map<string, string>();
  readonly #jobs = new Map<string, StudioJobView>();
  #explicitStatus: { readonly text: string; readonly at: string } | null = null;
  #waitSince: string | null = null;
  #presence: StudioPresence = {
    active: false,
    text: 'agent is idle',
    tool: null,
    since: null,
  };

  subscribe(listener: (event: StudioServerEvent) => void): () => void {
    this.#subscribers.add(listener);
    return () => {
      this.#subscribers.delete(listener);
    };
  }

  #emit(event: StudioServerEvent): void {
    for (const subscriber of [...this.#subscribers]) {
      try {
        subscriber(event);
      } catch {
        // A broken SSE connection must never break other subscribers.
      }
    }
  }

  registerProject(
    project: Project,
    action: 'opened' | 'created',
  ): StudioSnapshot {
    const snapshot = buildStudioSnapshot(project);
    const existing = this.#snapshots.get(project.id);
    if (existing === undefined || existing.revision !== snapshot.revision) {
      this.#snapshots.set(project.id, snapshot);
    }
    this.#emit({
      type: 'project',
      at: new Date().toISOString(),
      projectId: project.id,
      action,
      snapshot,
    });
    return snapshot;
  }

  publishRevision(
    project: Project,
    operation: string,
  ): { readonly snapshot: StudioSnapshot; readonly diff: StudioDiff } {
    const snapshot = buildStudioSnapshot(project);
    const previous = this.#snapshots.get(project.id) ?? null;
    const diff = diffStudioSnapshots(previous, snapshot, operation);
    this.#snapshots.set(project.id, snapshot);
    const record: StudioRevisionRecord = {
      projectId: project.id,
      revision: snapshot.revision,
      operation,
      diff,
      at: new Date().toISOString(),
    };
    const history = this.#revisions.get(project.id) ?? [];
    history.push(record);
    if (history.length > 100) history.splice(0, history.length - 100);
    this.#revisions.set(project.id, history);
    this.#emit({
      type: 'revision',
      at: record.at,
      projectId: project.id,
      revision: snapshot.revision,
      operation,
      snapshot,
      diff,
    });
    return { snapshot, diff };
  }

  publishToolStart(options: {
    readonly tool: string;
    readonly input?: unknown;
    readonly projectId?: string | null;
  }): string {
    const id = randomUUID();
    const now = new Date().toISOString();
    if (options.tool.startsWith('studio_')) {
      if (options.tool === 'studio_wait' && this.#waitSince === null) {
        this.#waitSince = now;
        this.#refreshPresence();
      }
      this.#specialCalls.set(id, options.tool);
      return id;
    }
    const call: StudioToolCall = {
      id,
      tool: options.tool,
      description: describeToolActivity(options.tool, options.input),
      presenceText: describeToolPresence(options.tool, options.input),
      projectId: options.projectId ?? null,
      startedAt: now,
      finishedAt: null,
      ok: null,
      revision: null,
      error: null,
    };
    this.#activity.set(id, call);
    if (this.#activity.size > 100) {
      const oldest = this.#activity.keys().next().value;
      if (oldest !== undefined) this.#activity.delete(oldest);
    }
    this.#emit({ type: 'tool', at: now, call });
    this.#refreshPresence();
    return id;
  }

  publishToolEnd(
    id: string,
    result: {
      readonly ok: boolean;
      readonly projectId?: string | null;
      readonly revision?: number | null;
      readonly error?: string | null;
    },
  ): void {
    const special = this.#specialCalls.get(id);
    if (special !== undefined) {
      this.#specialCalls.delete(id);
      if (special === 'studio_wait') {
        const stillWaiting = [...this.#specialCalls.values()].includes(
          'studio_wait',
        );
        if (!stillWaiting) {
          this.#waitSince = null;
          this.#refreshPresence();
        }
      }
      return;
    }
    const current = this.#activity.get(id);
    if (current === undefined) return;
    const now = new Date().toISOString();
    const call: StudioToolCall = {
      ...current,
      finishedAt: now,
      ok: result.ok,
      projectId: result.projectId ?? current.projectId,
      revision: result.revision ?? null,
      error: result.error ?? null,
    };
    this.#activity.set(id, call);
    this.#emit({ type: 'tool', at: now, call });
    this.#refreshPresence();
  }

  publishJob(job: StudioJobView): void {
    const previous = this.#jobs.get(job.id);
    if (
      previous !== undefined &&
      previous.status === job.status &&
      previous.error === job.error &&
      Math.abs(previous.progress - job.progress) < 0.05
    )
      return;
    this.#jobs.set(job.id, job);
    if (this.#jobs.size > 50) {
      const oldest = this.#jobs.keys().next().value;
      if (oldest !== undefined) this.#jobs.delete(oldest);
    }
    this.#emit({
      type: 'job',
      at: new Date().toISOString(),
      job,
    });
  }

  publishChat(message: StudioChatMessage): void {
    this.#emit({
      type: 'chat',
      at: message.createdAt,
      message,
    });
  }

  setExplicitStatus(text: string): StudioPresence {
    const at = new Date().toISOString();
    this.#explicitStatus = { text, at };
    this.#refreshPresence();
    return this.#presence;
  }

  currentPresence(): StudioPresence {
    return this.#presence;
  }

  #refreshPresence(): void {
    let next: StudioPresence;
    const active = [...this.#activity.values()]
      .reverse()
      .find(
        (call) => call.finishedAt === null && !call.tool.startsWith('studio_'),
      );
    if (active !== undefined) {
      next = {
        active: true,
        text: `agent is ${active.presenceText}…`,
        tool: active.tool,
        since: active.startedAt,
      };
    } else if (this.#waitSince !== null) {
      next = {
        active: true,
        text: 'agent is waiting for your message…',
        tool: 'studio_wait',
        since: this.#waitSince,
      };
    } else if (this.#explicitStatus !== null) {
      next = {
        active: false,
        text: this.#explicitStatus.text,
        tool: null,
        since: this.#explicitStatus.at,
      };
    } else {
      next = {
        active: false,
        text: 'agent is idle',
        tool: null,
        since: null,
      };
    }
    if (
      next.active !== this.#presence.active ||
      next.text !== this.#presence.text ||
      next.tool !== this.#presence.tool
    ) {
      this.#presence = next;
      this.#emit({
        type: 'presence',
        at: new Date().toISOString(),
        presence: next,
      });
    } else {
      this.#presence = next;
    }
  }

  snapshot(projectId: string): StudioSnapshot | null {
    return this.#snapshots.get(projectId) ?? null;
  }

  latestDiff(projectId: string, revision?: number): StudioDiff | null {
    const history = this.#revisions.get(projectId);
    if (history === undefined || history.length === 0) return null;
    if (revision === undefined) return history.at(-1)?.diff ?? null;
    return (
      history.find((record) => record.revision === revision)?.diff ??
      history.at(-1)?.diff ??
      null
    );
  }

  latestRevisionNumber(projectId: string): number | null {
    const snapshot = this.#snapshots.get(projectId);
    return snapshot?.revision ?? null;
  }

  revisionRecord(
    projectId: string,
    revision: number,
  ): StudioRevisionRecord | null {
    const history = this.#revisions.get(projectId);
    return history?.find((record) => record.revision === revision) ?? null;
  }

  currentSnapshot(projectId: string): StudioSnapshot | null {
    return this.#snapshots.get(projectId) ?? null;
  }

  state(projectId?: string): StudioStatePayload {
    const projects = [...this.#snapshots.values()].map((snapshot) => ({
      id: snapshot.projectId,
      name: snapshot.name,
      revision: snapshot.revision,
      updatedAt: snapshot.revisedAt,
    }));
    const selected = projectId ?? projects.at(-1)?.id ?? null;
    const snapshot =
      selected === null ? null : (this.#snapshots.get(selected) ?? null);
    const revisions =
      selected === null ? [] : (this.#revisions.get(selected) ?? []);
    const activity: StudioActivityEntry[] = [...this.#activity.values()]
      .filter(
        (call) =>
          selected === null ||
          call.projectId === null ||
          call.projectId === selected,
      )
      .slice(-50)
      .map((call) => {
        const record =
          call.revision === null || call.projectId === null
            ? undefined
            : revisions.find((entry) => entry.revision === call.revision);
        return {
          id: call.id,
          tool: call.tool,
          description: call.description,
          presenceText: call.presenceText,
          startedAt: call.startedAt,
          finishedAt: call.finishedAt,
          status:
            call.finishedAt === null
              ? 'running'
              : call.ok === false
                ? 'failed'
                : 'succeeded',
          revision: call.revision,
          projectId: call.projectId,
          error: call.error,
          summary: record?.diff.summary ?? null,
          chips: record?.diff.chips ?? [],
          gesture: record?.diff.gesture ?? null,
        };
      });
    return {
      serverTime: new Date().toISOString(),
      projects,
      selectedProjectId: selected,
      snapshot,
      latestDiff: selected === null ? null : this.latestDiff(selected),
      revisions: revisions.map((record) => ({
        revision: record.revision,
        operation: record.operation,
        at: record.at,
        summary: record.diff.summary,
      })),
      activity,
      jobs: [...this.#jobs.values()].slice(-20),
      presence: this.#presence,
    };
  }
}
