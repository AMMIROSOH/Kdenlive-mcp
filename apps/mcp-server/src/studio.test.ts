import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';

import { createMcpServer } from './server.js';
import { closeStudioServer, startStudioServer } from './studio-server.js';
import { WorkspaceService } from './workspace.js';

interface Envelope<T = Record<string, unknown>> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: { readonly code: string; readonly message: string };
}

function envelope<T = Record<string, unknown>>(
  result: Awaited<ReturnType<Client['callTool']>>,
): Envelope<T> {
  return result.structuredContent as Envelope<T>;
}

function withToken(base: string, path: string): string {
  return `${base}${path}${path.includes('?') ? '&' : '?'}token=studio-secret`;
}

class SseStream {
  readonly events: { readonly event: string; readonly data: unknown }[] = [];
  readonly #controller: AbortController;

  private constructor(controller: AbortController) {
    this.#controller = controller;
  }

  static async open(url: string): Promise<SseStream> {
    const controller = new AbortController();
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok || response.body === null)
      throw new Error(`SSE failed with ${String(response.status)}`);
    const stream = new SseStream(controller);
    void stream.#pump(response.body);
    return stream;
  }

  async #pump(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index = buffer.indexOf('\n\n');
        while (index >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          let event = 'message';
          let data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) event = line.slice(7).trim();
            else if (line.startsWith('data: ')) data += line.slice(6);
          }
          if (data.length > 0) {
            try {
              this.events.push({ event, data: JSON.parse(data) as unknown });
            } catch {
              // Ignore malformed test stream frames.
            }
          }
          index = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // The test aborts the stream on teardown.
    }
  }

  async waitFor<T>(
    eventName: string,
    predicate: (data: T) => boolean = () => true,
    timeoutMs = 10_000,
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      for (const entry of this.events) {
        if (entry.event === eventName && predicate(entry.data as T))
          return entry.data as T;
      }
      if (Date.now() > deadline)
        throw new Error(`Timed out waiting for SSE event ${eventName}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  close(): void {
    this.#controller.abort();
  }
}

describe('studio server and mailbox', () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.();
  });

  async function fixture() {
    const root = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-studio-'));
    const workspace = await WorkspaceService.create({
      allowedRoots: [root],
      stateRoot: join(root, '.state'),
      meltPath: process.execPath,
      ffmpegPath: process.execPath,
    });
    const server = await startStudioServer({
      workspace,
      token: 'studio-secret',
      port: 0,
    });
    const address = server.address();
    if (address === null || typeof address === 'string')
      throw new Error('Studio address unavailable');
    const base = `http://127.0.0.1:${String(address.port)}`;
    const mcp = createMcpServer({ workspace, clientId: 'studio-test' });
    const client = new Client({ name: 'studio-test', version: '1.0.0' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await mcp.connect(serverTransport);
    await client.connect(clientTransport);
    cleanup.push(async () => {
      await client.close();
      await mcp.close();
      await new Promise<void>((resolvePromise) =>
        server.close(() => resolvePromise()),
      );
      await workspace.close();
      await rm(root, { recursive: true, force: true });
    });
    return { root, workspace, base, client, server };
  }

  async function createProject(
    base: string,
    root: string,
    client: Client,
    name: string,
  ): Promise<string> {
    const created = envelope<{ id: string }>(
      await client.callTool({
        name: 'project_create',
        arguments: { path: join(root, name), name },
      }),
    );
    expect(created.ok).toBe(true);
    return String(created.data?.id);
  }

  async function postChat(
    base: string,
    text: string,
    projectId: string,
  ): Promise<Response> {
    return await fetch(withToken(base, '/api/chat'), {
      method: 'POST',
      headers: {
        authorization: 'Bearer studio-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text, projectId }),
    });
  }

  it('enforces loopback token auth and keeps project routes GET-only', async () => {
    const { base, client, root } = await fixture();
    expect((await fetch(`${base}/api/state`)).status).toBe(401);
    expect((await fetch(withToken(base, '/api/state'))).status).toBe(200);
    expect(
      (
        await fetch(`${base}/api/state`, {
          headers: { authorization: 'Bearer studio-secret' },
        })
      ).status,
    ).toBe(200);
    const projectId = await createProject(
      base,
      root,
      client,
      'readonly-project',
    );
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await fetch(withToken(base, '/api/state'), {
        method,
        headers: {
          authorization: 'Bearer studio-secret',
          'content-type': 'application/json',
        },
        ...(method === 'DELETE'
          ? {}
          : { body: JSON.stringify({ name: 'hacked' }) }),
      });
      expect(response.status).toBe(405);
    }
    const evilOrigin = await fetch(withToken(base, '/api/chat'), {
      method: 'POST',
      headers: {
        authorization: 'Bearer studio-secret',
        'content-type': 'application/json',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ text: 'hello', projectId }),
    });
    expect(evilOrigin.status).toBe(403);
    const badContentType = await fetch(withToken(base, '/api/chat'), {
      method: 'POST',
      headers: { authorization: 'Bearer studio-secret' },
      body: 'text/plain',
    });
    expect(badContentType.status).toBe(415);
    const chat = await postChat(base, 'hello agent', projectId);
    expect(chat.status).toBe(201);
    const state = (await (
      await fetch(withToken(base, `/api/state?projectId=${projectId}`))
    ).json()) as {
      ok: boolean;
      snapshot: { revision: number };
      chat: { text: string; role: string }[];
    };
    expect(state.ok).toBe(true);
    expect(state.snapshot.revision).toBe(0);
    expect(state.chat.some((message) => message.text === 'hello agent')).toBe(
      true,
    );
  });

  it('streams projected revisions, diffs, and tool activity over SSE', async () => {
    const { base, client, root } = await fixture();
    const sse = await SseStream.open(withToken(base, '/api/events'));
    const projectId = await createProject(base, root, client, 'stream-project');
    await sse.waitFor<{ snapshot: { projectId: string } }>(
      'project',
      (data) => data.snapshot.projectId === projectId,
    );
    const track = envelope(
      await client.callTool({
        name: 'timeline_add_track',
        arguments: {
          projectId,
          expectedRevision: 0,
          kind: 'video',
          name: 'V1',
        },
      }),
    );
    expect(track.ok).toBe(true);
    const rev1 = await sse.waitFor<{
      projectId: string;
      revision: number;
      snapshot: { tracks: unknown[] };
      diff: { gesture: string; summary: string };
    }>(
      'revision',
      (data) => data.projectId === projectId && data.revision === 1,
    );
    expect(rev1.snapshot.tracks).toHaveLength(1);
    expect(rev1.diff.gesture).toBe('track');
    const marker = envelope(
      await client.callTool({
        name: 'marker_edit',
        arguments: {
          projectId,
          expectedRevision: 1,
          action: 'add',
          items: [
            { frame: 15, kind: 'marker', label: 'Beat', color: '#3daee9' },
          ],
        },
      }),
    );
    expect(marker.ok).toBe(true);
    const rev2 = await sse.waitFor<{
      projectId: string;
      revision: number;
      snapshot: { markers: { label: string }[] };
      diff: { gesture: string; summary: string };
    }>(
      'revision',
      (data) => data.projectId === projectId && data.revision === 2,
    );
    expect(rev2.snapshot.markers[0]?.label).toBe('Beat');
    expect(rev2.diff.gesture).toBe('marker');
    expect(rev2.diff.summary).toBe('added 1 marker');
    const toolCall = await sse.waitFor<{
      call: {
        tool: string;
        ok: boolean;
        finishedAt: string | null;
        revision: number;
      };
    }>(
      'tool',
      (data) =>
        data.call.tool === 'marker_edit' &&
        data.call.finishedAt !== null &&
        data.call.ok,
    );
    expect(toolCall.call.revision).toBe(2);
    const state = (await (
      await fetch(withToken(base, `/api/state?projectId=${projectId}`))
    ).json()) as {
      snapshot: { revision: number; markers: { label: string }[] };
      activity: { summary: string | null; chips: unknown[] }[];
    };
    expect(state.snapshot.revision).toBe(2);
    expect(state.snapshot.markers[0]?.label).toBe('Beat');
    expect(
      state.activity.some((entry) => entry.summary === 'added 1 marker'),
    ).toBe(true);
    expect(JSON.stringify(state)).not.toContain(root);
    const diffPayload = (await (
      await fetch(
        withToken(base, `/api/diff?projectId=${projectId}&revision=2`),
      )
    ).json()) as { diff: { gesture: string } };
    expect(diffPayload.diff.gesture).toBe('marker');
    const unknownDiff = (await (
      await fetch(
        withToken(base, `/api/diff?projectId=${projectId}&revision=999`),
      )
    ).json()) as { diff: unknown };
    expect(unknownDiff.diff).toBeNull();
    sse.close();
  });

  it('queues chat for studio_wait and streams studio_say and presence back', async () => {
    const { base, client, workspace, root } = await fixture();
    const projectId = await createProject(
      base,
      root,
      client,
      'mailbox-project',
    );
    const sse = await SseStream.open(withToken(base, '/api/events'));
    expect(
      (await postChat(base, 'Make the intro shorter', projectId)).status,
    ).toBe(201);
    expect((await postChat(base, 'Then add a title', projectId)).status).toBe(
      201,
    );
    const waited = envelope<{
      messages: { text: string; role: string }[];
      timedOut: boolean;
    }>(
      await client.callTool({
        name: 'studio_wait',
        arguments: { projectId, timeoutSeconds: 5 },
      }),
    );
    expect(waited.ok).toBe(true);
    expect(waited.data?.timedOut).toBe(false);
    expect(waited.data?.messages.map((message) => message.text)).toEqual([
      'Make the intro shorter',
      'Then add a title',
    ]);

    const pendingWait = client.callTool({
      name: 'studio_wait',
      arguments: { projectId, timeoutSeconds: 5 },
    });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80));
    expect((await postChat(base, 'Live follow-up', projectId)).status).toBe(
      201,
    );
    const live = envelope<{ messages: { text: string }[] }>(await pendingWait);
    expect(live.data?.messages[0]?.text).toBe('Live follow-up');

    const said = envelope(
      await client.callTool({
        name: 'studio_say',
        arguments: { projectId, text: 'Done — trimmed the intro.' },
      }),
    );
    expect(said.ok).toBe(true);
    const chatEvent = await sse.waitFor<{
      message: { role: string; text: string };
    }>(
      'chat',
      (data) =>
        data.message.role === 'agent' &&
        data.message.text.includes('trimmed the intro'),
    );
    expect(chatEvent.message.role).toBe('agent');
    const state = (await (
      await fetch(withToken(base, `/api/state?projectId=${projectId}`))
    ).json()) as { chat: { role: string; text: string }[] };
    expect(
      state.chat.some(
        (message) =>
          message.role === 'agent' &&
          message.text === 'Done — trimmed the intro.',
      ),
    ).toBe(true);

    await client.callTool({
      name: 'studio_status',
      arguments: { text: 'wrapping up' },
    });
    const presence = await sse.waitFor<{ presence: { text: string } }>(
      'presence',
      (data) => data.presence.text === 'wrapping up',
    );
    expect(presence.presence.text).toBe('wrapping up');

    const timed = await workspace.mailbox.wait({ projectId, timeoutMs: 30 });
    expect(timed.timedOut).toBe(true);

    const revisionWait = client.callTool({
      name: 'studio_wait',
      arguments: { projectId, timeoutSeconds: 5 },
    });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 60));
    envelope(
      await client.callTool({
        name: 'timeline_add_track',
        arguments: {
          projectId,
          expectedRevision: 0,
          kind: 'video',
          name: 'V1',
        },
      }),
    );
    const revisionWake = envelope<{
      revision: { projectId: string; revision: number };
    }>(await revisionWait);
    expect(revisionWake.data?.revision.revision).toBe(1);
    sse.close();
  });

  it('serves read-only revision time machine, inspector errors, targeted chat context, and verify guards', async () => {
    const { base, client, root } = await fixture();
    const projectId = await createProject(base, root, client, 'wave2-project');
    const track = envelope(
      await client.callTool({
        name: 'timeline_add_track',
        arguments: {
          projectId,
          expectedRevision: 0,
          kind: 'video',
          name: 'V1',
        },
      }),
    );
    expect(track.ok).toBe(true);
    const marker = envelope(
      await client.callTool({
        name: 'marker_edit',
        arguments: {
          projectId,
          expectedRevision: 1,
          action: 'add',
          items: [
            { frame: 25, kind: 'marker', label: 'Cut', color: '#3daee9' },
          ],
        },
      }),
    );
    expect(marker.ok).toBe(true);
    const checkpoint = envelope(
      await client.callTool({
        name: 'project_checkpoint',
        arguments: { projectId, name: 'v2' },
      }),
    );
    expect(checkpoint.ok).toBe(true);
    const text = envelope(
      await client.callTool({
        name: 'text_edit',
        arguments: {
          projectId,
          expectedRevision: 2,
          action: 'add',
          items: [
            {
              start: 0,
              end: 30,
              text: 'After checkpoint',
              style: {
                preset: 'title',
                fontFamily: 'Noto Sans',
                fontSize: 32,
                color: '#ffffffff',
                backgroundColor: '#00000000',
                x: 0.1,
                y: 0.1,
                width: 0.8,
                height: 0.2,
                horizontalAlign: 'center',
                verticalAlign: 'middle',
              },
            },
          ],
        },
      }),
    );
    expect(text.ok).toBe(true);

    const historyResponse = await fetch(
      withToken(base, `/api/revisions?projectId=${projectId}`),
    );
    expect(historyResponse.status).toBe(200);
    const history = (await historyResponse.json()) as {
      ok: boolean;
      currentRevision: number;
      revisions: { revision: number; summary: string }[];
      checkpoints: { name: string; revision: number }[];
    };
    expect(history.currentRevision).toBe(3);
    expect(history.revisions.map((entry) => entry.revision)).toEqual([
      0, 1, 2, 3,
    ]);
    expect(history.checkpoints).toEqual([
      expect.objectContaining({ name: 'v2', revision: 2 }),
    ]);
    const oldSnapshot = (await (
      await fetch(
        withToken(base, `/api/snapshot?projectId=${projectId}&revision=1`),
      )
    ).json()) as {
      ok: boolean;
      snapshot: { revision: number; markers: unknown[]; texts: unknown[] };
      diff: { gesture: string };
    };
    expect(oldSnapshot.ok).toBe(true);
    expect(oldSnapshot.snapshot.revision).toBe(1);
    expect(oldSnapshot.snapshot.markers).toHaveLength(0);
    expect(oldSnapshot.snapshot.texts).toHaveLength(0);
    expect(oldSnapshot.diff.gesture).toBe('track');
    const checkpointSnapshot = (await (
      await fetch(
        withToken(base, `/api/snapshot?projectId=${projectId}&checkpoint=v2`),
      )
    ).json()) as {
      ok: boolean;
      revision: number;
      checkpoint: string;
      snapshot: { markers: unknown[]; texts: unknown[] };
    };
    expect(checkpointSnapshot.revision).toBe(2);
    expect(checkpointSnapshot.checkpoint).toBe('v2');
    expect(checkpointSnapshot.snapshot.markers).toHaveLength(1);
    expect(checkpointSnapshot.snapshot.texts).toHaveLength(0);
    expect(
      (
        await fetch(
          withToken(base, `/api/snapshot?projectId=${projectId}&revision=999`),
        )
      ).status,
    ).toBe(404);
    expect(JSON.stringify(history)).not.toContain(root);
    expect(JSON.stringify(oldSnapshot)).not.toContain(root);

    expect(
      (await fetch(withToken(base, `/api/inspector?projectId=${projectId}`)))
        .status,
    ).toBe(400);
    expect(
      (
        await fetch(
          withToken(
            base,
            `/api/inspector?projectId=${projectId}&clipId=missing`,
          ),
        )
      ).status,
    ).toBe(404);

    const targeted = await fetch(withToken(base, '/api/chat'), {
      method: 'POST',
      headers: {
        authorization: 'Bearer studio-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        text: 'Look at this frame',
        projectId,
        target: {
          kind: 'frame',
          frame: 25,
          timecode: '00:00:01:00',
          label: 'frame 25',
        },
      }),
    });
    expect(targeted.status).toBe(201);
    const targetedBody = (await targeted.json()) as {
      message: {
        target: { kind: string; frame: number };
        context: string;
      };
    };
    expect(targetedBody.message.target).toMatchObject({
      kind: 'frame',
      frame: 25,
    });
    expect(targetedBody.message.context).toContain('frame 25');
    expect(targetedBody.message.context).toContain(projectId);
    const waited = envelope<{
      messages: {
        text: string;
        target: { kind: string; frame: number } | null;
        context: string | null;
      }[];
    }>(
      await client.callTool({
        name: 'studio_wait',
        arguments: { projectId, timeoutSeconds: 5 },
      }),
    );
    expect(waited.data?.messages[0]?.target).toMatchObject({
      kind: 'frame',
      frame: 25,
    });
    expect(waited.data?.messages[0]?.context).toContain('frame 25');
    const invalidTarget = await fetch(withToken(base, '/api/chat'), {
      method: 'POST',
      headers: {
        authorization: 'Bearer studio-secret',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        text: 'Bad target',
        projectId,
        target: { kind: 'clip', clipId: null, frame: 0 },
      }),
    });
    expect(invalidTarget.status).toBe(400);

    expect(
      (
        await fetch(
          withToken(
            base,
            `/api/job/verify?projectId=${projectId}&jobId=missing`,
          ),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(
          withToken(
            base,
            `/api/job/output?projectId=${projectId}&jobId=missing`,
          ),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await fetch(
          withToken(base, `/api/snapshot?projectId=${projectId}&revision=abc`),
        )
      ).status,
    ).toBe(400);
    const otherProject = await createProject(base, root, client, 'wave2-other');
    const submission = envelope<{ id: string }>(
      await client.callTool({
        name: 'render_submit',
        arguments: {
          projectId,
          profileId: 'youtube-1080p',
          outputName: 'cross-project',
          maxAttempts: 1,
        },
      }),
    );
    expect(submission.ok).toBe(true);
    const submittedJobId = String(submission.data?.id);
    for (const route of [
      `/api/job/verify?projectId=${otherProject}&jobId=${submittedJobId}`,
      `/api/job/output?projectId=${otherProject}&jobId=${submittedJobId}`,
    ]) {
      expect((await fetch(withToken(base, route))).status).toBe(404);
    }
    for (const route of [
      `/api/revisions?projectId=${projectId}`,
      `/api/snapshot?projectId=${projectId}&revision=1`,
      `/api/inspector?projectId=${projectId}&clipId=x`,
      `/api/asset/thumbnail?projectId=${projectId}&assetId=x`,
      `/api/waveform?projectId=${projectId}&assetId=x`,
      `/api/job/verify?projectId=${projectId}&jobId=x`,
      `/api/job/output?projectId=${projectId}&jobId=x`,
    ]) {
      const response = await fetch(withToken(base, route), {
        method: 'POST',
        headers: {
          authorization: 'Bearer studio-secret',
          'content-type': 'application/json',
        },
        body: JSON.stringify({}),
      });
      expect(response.status).toBe(405);
    }
  });

  it('runs a scripted agent session end to end without HTTP mutations', async () => {
    const { base, client, workspace, root } = await fixture();
    const before = (await (
      await fetch(withToken(base, '/api/state'))
    ).json()) as { projects: unknown[] };
    expect(before.projects).toHaveLength(0);
    const projectId = await createProject(base, root, client, 'e2e-project');
    const sse = await SseStream.open(
      withToken(base, `/api/events?projectId=${projectId}`),
    );
    const track = envelope(
      await client.callTool({
        name: 'timeline_add_track',
        arguments: {
          projectId,
          expectedRevision: 0,
          kind: 'video',
          name: 'V1',
        },
      }),
    );
    expect(track.ok).toBe(true);
    const marker = envelope<{ revision: number }>(
      await client.callTool({
        name: 'marker_edit',
        arguments: {
          projectId,
          expectedRevision: 1,
          action: 'add',
          items: [
            { frame: 30, kind: 'chapter', label: 'Opening', color: '#f67400' },
          ],
        },
      }),
    );
    expect(marker.ok).toBe(true);
    const text = envelope<{ revision: number }>(
      await client.callTool({
        name: 'text_edit',
        arguments: {
          projectId,
          expectedRevision: 2,
          action: 'add',
          items: [
            {
              start: 0,
              end: 60,
              text: 'Hello studio',
              style: {
                preset: 'title',
                fontFamily: 'Noto Sans',
                fontSize: 42,
                color: '#ffffffff',
                backgroundColor: '#00000000',
                x: 0.1,
                y: 0.1,
                width: 0.8,
                height: 0.2,
                horizontalAlign: 'center',
                verticalAlign: 'middle',
              },
            },
          ],
        },
      }),
    );
    expect(text.ok).toBe(true);
    await sse.waitFor<{ revision: number }>(
      'revision',
      (data) => data.revision === 3,
    );
    const waitPromise = client.callTool({
      name: 'studio_wait',
      arguments: { projectId, timeoutSeconds: 5 },
    });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80));
    expect(
      (await postChat(base, 'Shorten the opening', projectId)).status,
    ).toBe(201);
    const received = envelope<{ messages: { text: string }[] }>(
      await waitPromise,
    );
    expect(received.data?.messages[0]?.text).toBe('Shorten the opening');
    const replied = envelope(
      await client.callTool({
        name: 'studio_say',
        arguments: { projectId, text: 'Opening marker moved to frame 12.' },
      }),
    );
    expect(replied.ok).toBe(true);
    const replyEvent = await sse.waitFor<{
      message: { role: string; text: string };
    }>(
      'chat',
      (data) =>
        data.message.role === 'agent' &&
        data.message.text === 'Opening marker moved to frame 12.',
    );
    expect(replyEvent.message.text).toContain('frame 12');
    const state = (await (
      await fetch(withToken(base, `/api/state?projectId=${projectId}`))
    ).json()) as {
      snapshot: {
        revision: number;
        tracks: unknown[];
        markers: { label: string }[];
        texts: { text: string }[];
      };
      chat: { role: string; text: string }[];
    };
    expect(state.snapshot.revision).toBe(3);
    expect(state.snapshot.tracks).toHaveLength(1);
    expect(state.snapshot.markers[0]?.label).toBe('Opening');
    expect(state.snapshot.texts[0]?.text).toBe('Hello studio');
    expect(state.chat.map((message) => message.role)).toEqual([
      'user',
      'agent',
    ]);
    expect(JSON.stringify(state)).not.toContain(root);
    const current = workspace.project(projectId);
    expect(current.revision).toBe(3);
    const mutationAttempt = await fetch(
      withToken(base, `/api/state?projectId=${projectId}`),
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer studio-secret',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          projectId,
          expectedRevision: 3,
          operation: 'timeline_add_track',
          kind: 'audio',
        }),
      },
    );
    expect(mutationAttempt.status).toBe(405);
    expect(workspace.project(projectId).revision).toBe(3);
    sse.close();
  });

  it('releases a cancelled studio_wait so the next wait receives the message', async () => {
    const { base, client, workspace, root } = await fixture();
    const projectId = await createProject(base, root, client, 'cancel-project');
    const controller = new AbortController();
    const pending = client.callTool(
      { name: 'studio_wait', arguments: { projectId, timeoutSeconds: 5 } },
      undefined,
      { signal: controller.signal },
    );
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 80));
    controller.abort();
    await pending.catch(() => undefined);
    expect(
      (await postChat(base, 'After the interrupt', projectId)).status,
    ).toBe(201);
    const waited = envelope<{
      messages: { text: string }[];
      timedOut: boolean;
    }>(
      await client.callTool({
        name: 'studio_wait',
        arguments: { projectId, timeoutSeconds: 5 },
      }),
    );
    expect(waited.data?.timedOut).toBe(false);
    expect(waited.data?.messages.map((message) => message.text)).toEqual([
      'After the interrupt',
    ]);

    const directController = new AbortController();
    const direct = workspace.mailbox.wait({
      projectId,
      timeoutMs: 5_000,
      signal: directController.signal,
    });
    directController.abort();
    const directResult = await direct;
    expect(directResult.messages).toEqual([]);
    expect(directResult.timedOut).toBe(true);
    expect((await postChat(base, 'Still queued', projectId)).status).toBe(201);
    const next = await workspace.mailbox.wait({ projectId, timeoutMs: 5_000 });
    expect(next.messages.map((message) => message.text)).toEqual([
      'Still queued',
    ]);
  });

  it('closes the studio server while an SSE tab is still connected', async () => {
    const { base, server } = await fixture();
    const sse = await SseStream.open(withToken(base, '/api/events'));
    let timer: NodeJS.Timeout | undefined;
    const outcome = await Promise.race([
      closeStudioServer(server).then(() => 'closed'),
      new Promise<string>((resolvePromise) => {
        timer = setTimeout(() => resolvePromise('hung'), 2_000);
      }),
    ]);
    if (timer !== undefined) clearTimeout(timer);
    expect(outcome).toBe('closed');
    sse.close();
  });
});
