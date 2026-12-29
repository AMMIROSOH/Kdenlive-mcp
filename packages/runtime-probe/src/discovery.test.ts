import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { findBundledRuntime } from './discovery.js';
import { probeCapabilities } from './probe.js';
import type { CommandResult, CommandRunner } from './runner.js';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
});

async function createBundle(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-bundle-'));
  roots.push(root);
  const bin = join(root, 'runtime', 'bin');
  await mkdir(bin, { recursive: true });
  const extension = process.platform === 'win32' ? '.exe' : '';
  for (const name of ['ffmpeg', 'ffprobe', 'melt']) {
    await writeFile(join(bin, `${name}${extension}`), '', 'utf8');
  }
  await mkdir(join(root, 'app', 'dist'), { recursive: true });
  return root;
}

class VersionRunner implements CommandRunner {
  async run(executable: string): Promise<CommandResult> {
    return {
      exitCode: 0,
      stdout: executable.includes('melt')
        ? 'melt 7.43.0'
        : executable.includes('ffprobe')
          ? 'ffprobe version 9.1'
          : 'ffmpeg version 9.1',
      stderr: '',
    };
  }
}

describe('bundled runtime discovery', () => {
  it('finds runtime/ beside the application directory', async () => {
    const root = await createBundle();
    const bundled = findBundledRuntime({
      env: {},
      startDirectories: [join(root, 'app', 'dist')],
    });
    expect(bundled?.root).toBe(join(root, 'runtime'));
    expect(
      bundled?.executables.melt.endsWith(
        process.platform === 'win32' ? 'melt.exe' : 'melt',
      ),
    ).toBe(true);
  });

  it('prefers the bundled runtime over environment overrides', async () => {
    const root = await createBundle();
    const snapshot = await probeCapabilities({
      env: {
        PATH: '',
        KDENLIVE_MCP_RUNTIME: join(root, 'runtime'),
        FFMPEG_PATH: process.execPath,
        FFPROBE_PATH: process.execPath,
        MELT_PATH: process.execPath,
      },
      runner: new VersionRunner(),
    });
    expect(snapshot.ffmpeg.source).toBe('bundled');
    expect(snapshot.ffprobe.source).toBe('bundled');
    expect(snapshot.mlt.source).toBe('bundled');
    expect(snapshot.mlt.path).toBe(
      join(
        root,
        'runtime',
        'bin',
        process.platform === 'win32' ? 'melt.exe' : 'melt',
      ),
    );
  });

  it('never searches the working directory for bundled executables', async () => {
    const root = await createBundle();
    const previous = process.cwd();
    try {
      process.chdir(root);
      expect(findBundledRuntime({ env: {} })).toBeNull();
    } finally {
      process.chdir(previous);
    }
  });

  it('allows explicitly selecting the host runtime over a bundle', async () => {
    const root = await createBundle();
    expect(
      findBundledRuntime({
        env: { KDENLIVE_MCP_RUNTIME: 'host' },
        startDirectories: [root],
      }),
    ).toBeNull();
  });

  it('keeps environment overrides when no bundle is present', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-nobundle-'));
    roots.push(empty);
    const snapshot = await probeCapabilities({
      env: {
        PATH: '',
        KDENLIVE_MCP_RUNTIME: join(empty, 'missing-runtime'),
        FFMPEG_PATH: process.execPath,
        FFPROBE_PATH: process.execPath,
        MELT_PATH: process.execPath,
      },
      runtimeSearchDirectories: [empty],
      runner: new VersionRunner(),
    });
    expect(snapshot.ffmpeg.source).toBe('environment');
    expect(snapshot.ffmpeg.path).toBe(process.execPath);
  });
});
