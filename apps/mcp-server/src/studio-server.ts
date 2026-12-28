import { timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http';

import { MeltBusyError } from '@kdenlive-mcp/render-core';

import { STUDIO_CSS, STUDIO_HTML, STUDIO_JS } from './studio-ui.js';
import type { StudioChatTarget, StudioServerEvent } from './studio-events.js';
import type { WorkspaceService } from './workspace.js';

export interface StudioServerOptions {
  readonly workspace: WorkspaceService;
  readonly token: string;
  readonly port?: number;
  readonly host?: '127.0.0.1' | '::1';
  readonly maxBodyBytes?: number;
}

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

function loopbackHost(value: string | undefined): boolean {
  if (value === undefined) return false;
  try {
    const hostname = new URL(`http://${value}`).hostname;
    return (
      hostname === '127.0.0.1' ||
      hostname === 'localhost' ||
      hostname === '[::1]' ||
      hostname === '::1'
    );
  } catch {
    return false;
  }
}

function loopbackOrigin(value: string | undefined): boolean {
  if (value === undefined) return true;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === '127.0.0.1' ||
        url.hostname === 'localhost' ||
        url.hostname === '[::1]' ||
        url.hostname === '::1')
    );
  } catch {
    return false;
  }
}

function tokenEquals(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return (
    actualBytes.length === expectedBytes.length &&
    timingSafeEqual(actualBytes, expectedBytes)
  );
}

function requestToken(req: IncomingMessage, url: URL): string | null {
  const header = req.headers.authorization;
  if (header !== undefined && header.startsWith('Bearer '))
    return header.slice(7);
  return url.searchParams.get('token');
}

function send(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer,
): void {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': contentType,
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(body));
}

function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): void {
  for (const [name, value] of Object.entries(headers))
    res.setHeader(name, value);
  sendJson(res, status, { ok: false, error: { code, message } });
}

async function readJson(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk)
      ? chunk
      : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > limit) throw new RangeError('Request body exceeds limit');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

function integerParam(
  url: URL,
  name: string,
  bounds: { min: number; max: number },
): number | null {
  const raw = url.searchParams.get(name);
  if (raw === null || !/^\d+$/u.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < bounds.min || value > bounds.max)
    return null;
  return value;
}

function historySelector(url: URL): {
  readonly revision?: number;
  readonly checkpoint?: string;
} | null {
  const checkpoint = url.searchParams.get('checkpoint');
  const revisionRaw = url.searchParams.get('revision');
  if (checkpoint !== null && checkpoint.length > 0) {
    if (checkpoint.length > 200) return null;
    return { checkpoint };
  }
  if (revisionRaw !== null) {
    if (!/^\d+$/u.test(revisionRaw)) return null;
    const revision = Number(revisionRaw);
    if (!Number.isSafeInteger(revision) || revision < 0) return null;
    return { revision };
  }
  return {};
}

function parseByteRange(
  header: string | undefined,
  size: number,
): { readonly start: number; readonly end: number } | 'invalid' | null {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/u.exec(header.trim());
  if (match === null) return 'invalid';
  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';
  if ((rawStart === '' && rawEnd === '') || size <= 0) return 'invalid';
  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return 'invalid';
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end))
    return 'invalid';
  if (start > end || start >= size) return 'invalid';
  return { start, end };
}

function parseChatTarget(value: unknown): StudioChatTarget | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object') throw new RangeError('Invalid target');
  const record = value as Record<string, unknown>;
  const kind = record.kind;
  if (kind !== 'clip' && kind !== 'frame')
    throw new RangeError('Target kind must be clip or frame');
  const clipId =
    kind === 'clip' &&
    typeof record.clipId === 'string' &&
    record.clipId.length > 0
      ? record.clipId.slice(0, 100)
      : null;
  if (kind === 'clip' && clipId === null)
    throw new RangeError('Clip target requires clipId');
  const frame = record.frame;
  if (
    typeof frame !== 'number' ||
    !Number.isSafeInteger(frame) ||
    frame < 0 ||
    frame > 10_000_000
  )
    throw new RangeError('Target frame is invalid');
  const timecode =
    typeof record.timecode === 'string' && record.timecode.length <= 32
      ? record.timecode
      : '';
  const label =
    typeof record.label === 'string' && record.label.length > 0
      ? record.label.slice(0, 160)
      : kind === 'clip'
        ? 'clip'
        : `frame ${String(frame)}`;
  return { kind, clipId, frame, timecode, label };
}

function errorCode(error: unknown): string {
  if (error instanceof MeltBusyError) return 'MELT_BUSY';
  if (error instanceof RangeError) return 'INVALID_REQUEST';
  if (error instanceof Error) {
    if (error.message.includes('not open')) return 'PROJECT_NOT_FOUND';
    if (error.message.includes('outside configured roots'))
      return 'PATH_OUTSIDE_ROOTS';
  }
  return 'PREVIEW_UNAVAILABLE';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function renderHtml(token: string): string {
  const safe = escapeHtml(token);
  return STUDIO_HTML.replaceAll('__STUDIO_TOKEN__', safe);
}

async function listen(
  http: HttpServer,
  host: string,
  requestedPort: number,
): Promise<void> {
  const attempt = async (port: number): Promise<void> =>
    await new Promise<void>((resolvePromise, rejectPromise) => {
      const onError = (error: NodeJS.ErrnoException): void => {
        http.off('listening', onListening);
        rejectPromise(error);
      };
      const onListening = (): void => {
        http.off('error', onError);
        resolvePromise();
      };
      http.once('error', onError);
      http.once('listening', onListening);
      http.listen(port, host);
    });
  try {
    await attempt(requestedPort);
  } catch (error) {
    if (
      requestedPort !== 0 &&
      error instanceof Error &&
      'code' in error &&
      error.code === 'EADDRINUSE'
    ) {
      await attempt(0);
      return;
    }
    throw error;
  }
}

export async function startStudioServer(
  options: StudioServerOptions,
): Promise<HttpServer> {
  const host = options.host ?? '127.0.0.1';
  const maxBodyBytes = options.maxBodyBytes ?? 16 * 1024;
  const workspace = options.workspace;

  const http = createServer((req, res) => {
    void handle(req, res).catch((error: unknown) => {
      process.stderr.write(
        `Studio server error: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      if (!res.headersSent)
        sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
      else res.end();
    });
  });

  async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;
    if (pathname === '/favicon.ico') {
      res.writeHead(204, { ...SECURITY_HEADERS });
      res.end();
      return;
    }
    if (
      !loopbackHost(req.headers.host) ||
      !loopbackOrigin(req.headers.origin)
    ) {
      sendError(res, 403, 'FORBIDDEN', 'Host or Origin is not allowed');
      return;
    }
    if (req.method === 'POST') {
      if (pathname !== '/api/chat') {
        sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Route is read-only', {
          allow: 'GET',
        });
        return;
      }
      const token = requestToken(req, url);
      if (token === null || !tokenEquals(token, options.token)) {
        sendError(res, 401, 'UNAUTHORIZED', 'Studio token is required', {
          'www-authenticate': 'Bearer',
        });
        return;
      }
      if (
        !(req.headers['content-type'] ?? '')
          .toLowerCase()
          .startsWith('application/json')
      ) {
        sendError(
          res,
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Content-Type must be application/json',
        );
        return;
      }
      let parsed: unknown;
      try {
        parsed = await readJson(req, maxBodyBytes);
      } catch (error) {
        sendError(
          res,
          error instanceof RangeError ? 413 : 400,
          'INVALID_BODY',
          'Invalid or oversized JSON body',
        );
        return;
      }
      const record =
        typeof parsed === 'object' && parsed !== null
          ? (parsed as Record<string, unknown>)
          : {};
      const text = typeof record.text === 'string' ? record.text : null;
      if (text === null || text.trim().length === 0 || text.length > 4_000) {
        sendError(
          res,
          400,
          'INVALID_MESSAGE',
          'text must be 1 to 4000 characters',
        );
        return;
      }
      const projectIdValue =
        typeof record.projectId === 'string' && record.projectId.length > 0
          ? record.projectId
          : undefined;
      let target: StudioChatTarget | null;
      try {
        target = parseChatTarget(record.target);
      } catch (error) {
        sendError(
          res,
          400,
          'INVALID_TARGET',
          error instanceof Error ? error.message : 'Invalid target',
        );
        return;
      }
      try {
        const message = workspace.studioPostMessage({
          text,
          ...(projectIdValue === undefined
            ? {}
            : { projectId: projectIdValue }),
          ...(target === null ? {} : { target }),
        });
        sendJson(res, 201, { ok: true, message });
      } catch (error) {
        sendError(
          res,
          400,
          'INVALID_MESSAGE',
          error instanceof Error ? error.message : 'Invalid message',
        );
      }
      return;
    }
    if (req.method !== 'GET') {
      sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed', {
        allow: 'GET, POST',
      });
      return;
    }
    const token = requestToken(req, url);
    if (token === null || !tokenEquals(token, options.token)) {
      sendError(res, 401, 'UNAUTHORIZED', 'Studio token is required', {
        'www-authenticate': 'Bearer',
      });
      return;
    }
    if (pathname === '/' || pathname === '/index.html') {
      send(res, 200, 'text/html; charset=utf-8', renderHtml(options.token));
      return;
    }
    if (pathname === '/app.css') {
      send(res, 200, 'text/css; charset=utf-8', STUDIO_CSS);
      return;
    }
    if (pathname === '/app.js') {
      send(res, 200, 'text/javascript; charset=utf-8', STUDIO_JS);
      return;
    }
    if (pathname === '/api/state') {
      const projectId = url.searchParams.get('projectId') ?? undefined;
      sendJson(res, 200, {
        ok: true,
        ...workspace.studioState(projectId),
      });
      return;
    }
    if (pathname === '/api/diff') {
      const state = workspace.events.state();
      const projectId =
        url.searchParams.get('projectId') ??
        state.selectedProjectId ??
        undefined;
      if (projectId === undefined) {
        sendJson(res, 200, { ok: true, diff: null });
        return;
      }
      const revisionRaw = url.searchParams.get('revision');
      const revision =
        revisionRaw !== null && /^\d+$/u.test(revisionRaw)
          ? Number(revisionRaw)
          : undefined;
      sendJson(res, 200, {
        ok: true,
        projectId,
        diff: workspace.events.latestDiff(projectId, revision),
      });
      return;
    }
    if (pathname === '/api/revisions') {
      const projectId =
        url.searchParams.get('projectId') ??
        workspace.events.state().selectedProjectId;
      if (projectId === null) {
        sendJson(res, 200, {
          ok: true,
          projectId: null,
          currentRevision: null,
          revisions: [],
          checkpoints: [],
        });
        return;
      }
      try {
        sendJson(res, 200, {
          ok: true,
          ...workspace.studioRevisions(projectId),
        });
      } catch (error) {
        sendError(
          res,
          404,
          'PROJECT_NOT_FOUND',
          error instanceof Error ? error.message : 'Project not found',
        );
      }
      return;
    }
    if (pathname === '/api/snapshot') {
      const projectId =
        url.searchParams.get('projectId') ??
        workspace.events.state().selectedProjectId;
      const selector = historySelector(url);
      if (projectId === null || selector === null) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and a valid revision or checkpoint are required',
        );
        return;
      }
      try {
        sendJson(res, 200, {
          ok: true,
          ...workspace.studioSnapshotAt(projectId, selector),
        });
      } catch (error) {
        sendError(res, 404, 'SNAPSHOT_NOT_FOUND', 'Snapshot not found');
      }
      return;
    }
    if (pathname === '/api/inspector') {
      const projectId = url.searchParams.get('projectId');
      const clipId = url.searchParams.get('clipId');
      const selector = historySelector(url);
      if (
        projectId === null ||
        clipId === null ||
        clipId.length === 0 ||
        clipId.length > 100 ||
        selector === null
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and clipId are required',
        );
        return;
      }
      try {
        sendJson(res, 200, {
          ok: true,
          projectId,
          detail: workspace.studioClipDetail(projectId, clipId, selector),
        });
      } catch (error) {
        sendError(
          res,
          error instanceof RangeError ? 404 : 400,
          error instanceof RangeError ? 'CLIP_NOT_FOUND' : 'PROJECT_NOT_FOUND',
          error instanceof RangeError
            ? 'Clip not found'
            : 'Project is not open',
        );
      }
      return;
    }
    if (pathname === '/api/asset/thumbnail') {
      const projectId = url.searchParams.get('projectId');
      const assetId = url.searchParams.get('assetId');
      const width = integerParam(url, 'width', { min: 64, max: 640 }) ?? 160;
      const selector = historySelector(url);
      if (
        projectId === null ||
        assetId === null ||
        assetId.length === 0 ||
        assetId.length > 100 ||
        selector === null
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and assetId are required',
        );
        return;
      }
      try {
        const thumbnail = await workspace.studioAssetThumbnail({
          projectId,
          assetId,
          width,
          ...selector,
        });
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': thumbnail.contentType,
          'content-length': thumbnail.bytes.length,
          'cache-control': 'no-store',
        });
        res.end(thumbnail.bytes);
      } catch (error) {
        sendError(
          res,
          error instanceof RangeError
            ? 400
            : error instanceof MeltBusyError
              ? 503
              : 502,
          error instanceof RangeError ? 'INVALID_REQUEST' : 'MEDIA_UNAVAILABLE',
          error instanceof RangeError
            ? 'Asset is not available for a thumbnail'
            : 'Thumbnail unavailable',
        );
      }
      return;
    }
    if (pathname === '/api/waveform') {
      const projectId = url.searchParams.get('projectId');
      const assetId = url.searchParams.get('assetId');
      const points = integerParam(url, 'points', { min: 64, max: 2000 }) ?? 400;
      const selector = historySelector(url);
      if (
        projectId === null ||
        assetId === null ||
        assetId.length === 0 ||
        assetId.length > 100 ||
        selector === null
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and assetId are required',
        );
        return;
      }
      try {
        sendJson(res, 200, {
          ok: true,
          waveform: await workspace.studioAssetWaveform({
            projectId,
            assetId,
            points,
            ...selector,
          }),
        });
      } catch (error) {
        sendError(
          res,
          error instanceof RangeError ? 400 : 502,
          error instanceof RangeError ? 'INVALID_REQUEST' : 'MEDIA_UNAVAILABLE',
          error instanceof RangeError
            ? 'Asset has no analysable audio'
            : 'Waveform unavailable',
        );
      }
      return;
    }
    if (pathname === '/api/job/verify') {
      const projectId = url.searchParams.get('projectId');
      const jobId = url.searchParams.get('jobId');
      if (
        projectId === null ||
        jobId === null ||
        jobId.length === 0 ||
        jobId.length > 100
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and jobId are required',
        );
        return;
      }
      try {
        const report = await workspace.studioVerifyJobAsync(projectId, jobId);
        sendJson(res, 200, { ok: true, projectId, jobId, ...report });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Verification unavailable';
        sendError(
          res,
          message.includes('not found')
            ? 404
            : error instanceof RangeError
              ? 400
              : 502,
          error instanceof RangeError
            ? 'INVALID_REQUEST'
            : message.includes('not found')
              ? 'JOB_NOT_FOUND'
              : 'VERIFICATION_FAILED',
          message,
        );
      }
      return;
    }
    if (pathname === '/api/job/output') {
      const projectId = url.searchParams.get('projectId');
      const jobId = url.searchParams.get('jobId');
      if (
        projectId === null ||
        jobId === null ||
        jobId.length === 0 ||
        jobId.length > 100
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and jobId are required',
        );
        return;
      }
      try {
        const artifact = await workspace.studioJobArtifact(projectId, jobId);
        const range = parseByteRange(req.headers.range, artifact.size);
        if (range === 'invalid') {
          sendError(
            res,
            416,
            'RANGE_NOT_SATISFIABLE',
            'Requested range is not satisfiable',
            { 'content-range': `bytes */${String(artifact.size)}` },
          );
          return;
        }
        const start = range === null ? 0 : range.start;
        const end = range === null ? artifact.size - 1 : range.end;
        const headers: Record<string, string> = {
          ...SECURITY_HEADERS,
          'content-type': artifact.contentType,
          'content-length': String(artifact.size === 0 ? 0 : end - start + 1),
          'cache-control': 'no-store',
          'accept-ranges': 'bytes',
          'content-disposition': `inline; filename="${artifact.name.replaceAll('"', '')}"`,
        };
        if (range !== null)
          headers['content-range'] =
            `bytes ${String(start)}-${String(end)}/${String(artifact.size)}`;
        res.writeHead(range === null ? 200 : 206, headers);
        if (artifact.size === 0) {
          res.end();
          return;
        }
        const stream = createReadStream(artifact.path, { start, end });
        stream.on('error', () => {
          if (!res.destroyed) res.destroy();
        });
        stream.pipe(res);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Output unavailable';
        sendError(
          res,
          message.includes('not found')
            ? 404
            : message.includes('not ready')
              ? 409
              : 502,
          message.includes('not found')
            ? 'JOB_NOT_FOUND'
            : 'OUTPUT_UNAVAILABLE',
          message,
        );
      }
      return;
    }
    if (pathname === '/api/events') {
      const projectId = url.searchParams.get('projectId') ?? undefined;
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      const sendEvent = (event: StudioServerEvent): void => {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      };
      res.write('retry: 2000\n\n');
      res.write(
        `event: state\ndata: ${JSON.stringify({
          type: 'state',
          state: workspace.studioState(projectId),
        })}\n\n`,
      );
      const unsubscribe = workspace.events.subscribe((event) => {
        if (
          projectId !== undefined &&
          'projectId' in event &&
          event.projectId !== projectId &&
          event.projectId !== null
        )
          return;
        sendEvent(event);
      });
      const heartbeat = setInterval(() => {
        res.write(': keep-alive\n\n');
      }, 15_000);
      heartbeat.unref();
      const cleanup = (): void => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      req.on('close', cleanup);
      req.on('error', cleanup);
      res.on('error', cleanup);
      return;
    }
    if (pathname === '/api/preview/still') {
      const projectId = url.searchParams.get('projectId');
      const frame = integerParam(url, 'frame', {
        min: 0,
        max: 10_000_000,
      });
      const width = integerParam(url, 'width', { min: 160, max: 1920 }) ?? 960;
      const selector = historySelector(url);
      if (projectId === null || frame === null || selector === null) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId and frame are required',
        );
        return;
      }
      const abort = new AbortController();
      const abortIfClosed = (): void => {
        if (!res.writableEnded) abort.abort();
      };
      res.on('close', abortIfClosed);
      try {
        const preview = await workspace.studioPreviewStill({
          projectId,
          frame,
          width,
          signal: abort.signal,
          ...selector,
        });
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': 'image/png',
          'content-length': preview.bytes.length,
          'cache-control': 'no-store',
          'x-preview-cache': preview.artifact.cached ? 'hit' : 'miss',
          'x-preview-key': preview.artifact.cacheKey,
        });
        res.end(preview.bytes);
      } catch (error) {
        if (res.destroyed || res.writableEnded || abort.signal.aborted) return;
        sendError(
          res,
          error instanceof RangeError
            ? 400
            : error instanceof MeltBusyError
              ? 503
              : 502,
          errorCode(error),
          error instanceof MeltBusyError
            ? 'A render job is using Melt; try again shortly'
            : 'Preview could not be rendered',
        );
      } finally {
        res.off('close', abortIfClosed);
      }
      return;
    }
    if (pathname === '/api/preview/range') {
      const projectId = url.searchParams.get('projectId');
      const start = integerParam(url, 'start', { min: 0, max: 10_000_000 });
      const end = integerParam(url, 'end', { min: 1, max: 10_000_000 });
      const qualityRaw = url.searchParams.get('quality');
      const quality = qualityRaw === '720p' ? '720p' : '480p';
      const selector = historySelector(url);
      if (
        projectId === null ||
        start === null ||
        end === null ||
        end <= start ||
        selector === null
      ) {
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'projectId, start, and end are required',
        );
        return;
      }
      const abort = new AbortController();
      const abortIfClosed = (): void => {
        if (!res.writableEnded) abort.abort();
      };
      res.on('close', abortIfClosed);
      try {
        const preview = await workspace.studioPreviewRange({
          projectId,
          start,
          end,
          quality,
          signal: abort.signal,
          ...selector,
        });
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': 'video/mp4',
          'content-length': preview.bytes.length,
          'cache-control': 'no-store',
          'x-preview-cache': preview.artifact.cached ? 'hit' : 'miss',
          'x-preview-key': preview.artifact.cacheKey,
        });
        res.end(preview.bytes);
      } catch (error) {
        if (res.destroyed || res.writableEnded || abort.signal.aborted) return;
        sendError(
          res,
          error instanceof RangeError
            ? 400
            : error instanceof MeltBusyError
              ? 503
              : 502,
          errorCode(error),
          error instanceof MeltBusyError
            ? 'A render job is using Melt; try again shortly'
            : 'Preview could not be rendered',
        );
      } finally {
        res.off('close', abortIfClosed);
      }
      return;
    }
    sendError(res, 404, 'NOT_FOUND', 'Not found');
  }

  await listen(http, host, options.port ?? 7600);
  return http;
}

export function studioUrl(server: HttpServer, token: string): string {
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('Studio address unavailable');
  return `http://127.0.0.1:${String(address.port)}/?token=${encodeURIComponent(token)}`;
}

export async function closeStudioServer(server: HttpServer): Promise<void> {
  const closed = new Promise<void>((resolvePromise) =>
    server.close(() => resolvePromise()),
  );
  server.closeAllConnections();
  await closed;
}
