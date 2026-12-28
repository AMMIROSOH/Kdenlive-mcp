import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ProjectStore,
  createProject,
  newId,
  projectSchema,
  type Clip,
} from '@kdenlive-mcp/project-core';
import { resolveRuntimeExecutable } from '@kdenlive-mcp/render-core';
import { afterEach, describe, expect, it } from 'vitest';

import { WorkspaceService } from './workspace.js';

function hasRealMelt(): boolean {
  const executable = resolveRuntimeExecutable('melt');
  if (!existsSync(executable)) return false;
  const probe = spawnSync(executable, ['-version'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (probe.status !== 0) return false;
  return /(?:melt|mlt)/iu.test(`${probe.stdout}${probe.stderr}`);
}

const suite = hasRealMelt() ? describe : describe.skip;

const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

suite('studio preview pipeline (requires melt)', () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (cleanup.length > 0) await cleanup.pop()?.();
  });

  it('renders cached stills and range previews by content hash', async () => {
    const root = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-preview-'));
    await mkdir(join(root, 'media'), { recursive: true });
    const imagePath = join(root, 'media', 'still.png');
    await writeFile(imagePath, Buffer.from(PNG_1X1, 'base64'));
    const assetId = newId();
    const clip: Clip = {
      id: newId(),
      assetId,
      name: 'Still image',
      timelineStart: 0,
      sourceIn: 0,
      sourceOut: 30,
      speed: { numerator: 1, denominator: 1 },
      transform: { x: 0, y: 0, width: 320, height: 180, rotation: 0 },
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      opacity: 1,
      audio: { volume: 1, pan: 0, muted: false },
      linkedClipIds: [],
      propertyKeyframes: {},
      effects: [],
    };
    const project = projectSchema.parse({
      ...createProject('Preview project', {
        settings: {
          fps: { numerator: 30, denominator: 1 },
          width: 320,
          height: 180,
          audioSampleRate: 48_000,
          color: {
            primaries: 'bt709',
            transfer: 'bt709',
            matrix: 'bt709',
            range: 'limited',
          },
          exportDefaults: {
            profile: 'youtube-1080p',
            videoCodec: 'libx264',
            audioCodec: 'aac',
          },
        },
      }),
      assets: [
        {
          id: assetId,
          name: 'still.png',
          kind: 'image',
          location: { kind: 'external', path: imagePath },
          sha256: 'a'.repeat(64),
          probe: {
            durationFrames: 30,
            durationSeconds: 1,
            formatName: 'png',
            sizeBytes: 68,
            video: null,
            audio: null,
          },
        },
      ],
      tracks: [
        {
          id: newId(),
          name: 'V1',
          kind: 'video',
          locked: false,
          syncLocked: false,
          muted: false,
          hidden: false,
          clips: [clip],
        },
      ],
    });
    const store = await ProjectStore.create(join(root, 'project'), project);
    store.close();
    const workspace = await WorkspaceService.create({
      allowedRoots: [root],
      stateRoot: join(root, '.state'),
    });
    cleanup.push(async () => {
      await workspace.close();
      await rm(root, { recursive: true, force: true });
    });
    await workspace.openProject(join(root, 'project'));
    const still = await workspace.studioPreviewStill({
      projectId: project.id,
      frame: 5,
      width: 320,
    });
    expect(still.bytes.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(still.artifact.cached).toBe(false);
    const stillAgain = await workspace.studioPreviewStill({
      projectId: project.id,
      frame: 5,
      width: 320,
    });
    expect(stillAgain.artifact.cached).toBe(true);
    expect(stillAgain.artifact.cacheKey).toBe(still.artifact.cacheKey);

    const range = await workspace.studioPreviewRange({
      projectId: project.id,
      start: 0,
      end: 15,
      quality: '480p',
    });
    expect(range.bytes.length).toBeGreaterThan(100);
    expect(range.bytes.subarray(4, 8).toString('ascii')).toBe('ftyp');
    const rangeAgain = await workspace.studioPreviewRange({
      projectId: project.id,
      start: 0,
      end: 15,
      quality: '480p',
    });
    expect(rangeAgain.artifact.cached).toBe(true);
    expect(rangeAgain.artifact.cacheKey).toBe(range.artifact.cacheKey);
  }, 60_000);
});
