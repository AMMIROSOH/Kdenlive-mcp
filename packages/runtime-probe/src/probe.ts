import { arch, platform } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { capabilitySnapshotSchema, type CapabilitySnapshot } from './schema.js';
import {
  parseFfmpegFilters,
  parseFfmpegTable,
  parseHardwareAccelerationMethods,
  parseMltServices,
  parseVersion,
  selectHardwareEncoders,
} from './parsers.js';
import { findBundledRuntime } from './discovery.js';
import { resolveExecutable } from './resolve.js';
import type { CommandResult, CommandRunner } from './runner.js';

interface ProbeOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly now?: () => Date;
  readonly runner: CommandRunner;
  readonly runtimeSearchDirectories?: readonly string[];
}

interface ConfiguredRuntimePath {
  readonly path: string;
  readonly source: 'environment' | 'kdenlive-root' | 'standard-directory';
}

function configuredRuntimePath(
  env: NodeJS.ProcessEnv,
  explicitName: 'FFMPEG_PATH' | 'FFPROBE_PATH' | 'MELT_PATH',
  executable: 'ffmpeg' | 'ffprobe' | 'melt',
): ConfiguredRuntimePath | undefined {
  const explicit = env[explicitName];
  if (explicit !== undefined) return { path: explicit, source: 'environment' };
  const rootEntries = [
    [env.KDENLIVE_ROOT, 'kdenlive-root'],
    [env.MLT_ROOT, 'kdenlive-root'],
    [
      process.platform === 'win32' && env.ProgramFiles !== undefined
        ? join(env.ProgramFiles, 'Kdenlive')
        : undefined,
      'standard-directory',
    ],
    [
      process.platform === 'win32' && env['ProgramFiles(x86)'] !== undefined
        ? join(env['ProgramFiles(x86)'], 'Kdenlive')
        : undefined,
      'standard-directory',
    ],
    [
      process.platform === 'win32' && env.LOCALAPPDATA !== undefined
        ? join(env.LOCALAPPDATA, 'Programs', 'Kdenlive')
        : undefined,
      'standard-directory',
    ],
    [env.APPDIR, 'standard-directory'],
    [process.platform !== 'win32' ? '/usr' : undefined, 'standard-directory'],
    [
      process.platform !== 'win32' ? '/usr/local' : undefined,
      'standard-directory',
    ],
    [
      process.platform !== 'win32' ? '/opt/kdenlive' : undefined,
      'standard-directory',
    ],
  ] as const;
  const fileName =
    process.platform === 'win32' ? `${executable}.exe` : executable;
  for (const [root, source] of rootEntries) {
    if (root === undefined || root === '') continue;
    for (const candidate of [
      join(root, 'bin', fileName),
      join(root, fileName),
    ]) {
      if (existsSync(candidate)) return { path: candidate, source };
    }
  }
  return undefined;
}

function combined(result: CommandResult): string {
  return `${result.stdout}\n${result.stderr}`;
}

function resultError(result: CommandResult): string | null {
  return result.exitCode === 0
    ? null
    : `Exited with code ${String(result.exitCode)}`;
}

async function safeRun(
  runner: CommandRunner,
  executable: string,
  args: readonly string[],
): Promise<CommandResult> {
  try {
    return await runner.run(executable, args);
  } catch (error) {
    return {
      exitCode: -1,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function probeCapabilities(
  options: ProbeOptions,
): Promise<CapabilitySnapshot> {
  const env = options.env ?? process.env;
  const bundled = findBundledRuntime({
    env,
    ...(options.runtimeSearchDirectories === undefined
      ? {}
      : { startDirectories: options.runtimeSearchDirectories }),
  });
  const configured = {
    ffmpeg: configuredRuntimePath(env, 'FFMPEG_PATH', 'ffmpeg'),
    ffprobe: configuredRuntimePath(env, 'FFPROBE_PATH', 'ffprobe'),
    melt: configuredRuntimePath(env, 'MELT_PATH', 'melt'),
  };
  const resolved = await Promise.all(
    (['ffmpeg', 'ffprobe', 'melt'] as const).map(async (name) => {
      if (bundled !== null) {
        return {
          path: bundled.executables[name],
          source: 'bundled' as const,
        };
      }
      const configuredEntry = configured[name];
      const path = await resolveExecutable(name, configuredEntry?.path, {
        path: env.PATH,
      });
      if (path === null) return { path: null, source: 'missing' as const };
      if (configuredEntry !== undefined)
        return { path, source: configuredEntry.source };
      return { path, source: 'path' as const };
    }),
  );
  const [ffmpegResolved, ffprobeResolved, meltResolved] = resolved;
  const ffmpegPath = ffmpegResolved?.path ?? null;
  const ffprobePath = ffprobeResolved?.path ?? null;
  const meltPath = meltResolved?.path ?? null;

  const unavailable = {
    available: false,
    path: null,
    version: null,
    error: 'Executable not found',
    source: 'missing' as const,
  };

  const ffmpeg =
    ffmpegPath === null
      ? {
          ...unavailable,
          codecs: [],
          encoders: [],
          filters: [],
          hardwareAccelerationMethods: [],
          hardwareEncoders: [],
        }
      : {
          ...(await probeFfmpeg(options.runner, ffmpegPath)),
          source: ffmpegResolved?.source ?? ('missing' as const),
        };
  const ffprobe =
    ffprobePath === null
      ? unavailable
      : {
          ...(await probeVersion(options.runner, ffprobePath, 'ffprobe')),
          source: ffprobeResolved?.source ?? ('missing' as const),
        };
  const mlt =
    meltPath === null
      ? {
          ...unavailable,
          producers: [],
          consumers: [],
          filters: [],
          transitions: [],
        }
      : {
          ...(await probeMlt(options.runner, meltPath)),
          source: meltResolved?.source ?? ('missing' as const),
        };

  return capabilitySnapshotSchema.parse({
    schemaVersion: 1,
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    platform: { os: platform(), architecture: arch(), node: process.version },
    ffmpeg,
    ffprobe,
    mlt,
  });
}

async function probeVersion(
  runner: CommandRunner,
  path: string,
  product: 'ffprobe',
): Promise<Omit<CapabilitySnapshot['ffprobe'], 'source'>> {
  const result = await safeRun(runner, path, ['-version']);
  return {
    available: result.exitCode === 0,
    path,
    version: parseVersion(combined(result), product),
    error: resultError(result),
  };
}

async function probeFfmpeg(
  runner: CommandRunner,
  path: string,
): Promise<Omit<CapabilitySnapshot['ffmpeg'], 'source'>> {
  const [version, codecs, encoders, filters, hwaccels] = await Promise.all([
    safeRun(runner, path, ['-version']),
    safeRun(runner, path, ['-hide_banner', '-codecs']),
    safeRun(runner, path, ['-hide_banner', '-encoders']),
    safeRun(runner, path, ['-hide_banner', '-filters']),
    safeRun(runner, path, ['-hide_banner', '-hwaccels']),
  ]);
  const parsedEncoders = parseFfmpegTable(combined(encoders));
  const failures = [version, codecs, encoders, filters, hwaccels].filter(
    (result) => result.exitCode !== 0,
  );
  return {
    available: failures.length === 0,
    path,
    version: parseVersion(combined(version), 'ffmpeg'),
    error:
      failures.length === 0
        ? null
        : `${String(failures.length)} FFmpeg queries failed`,
    codecs: parseFfmpegTable(combined(codecs)),
    encoders: parsedEncoders,
    filters: parseFfmpegFilters(combined(filters)),
    hardwareAccelerationMethods: parseHardwareAccelerationMethods(
      combined(hwaccels),
    ),
    hardwareEncoders: selectHardwareEncoders(parsedEncoders),
  };
}

async function probeMlt(
  runner: CommandRunner,
  path: string,
): Promise<Omit<CapabilitySnapshot['mlt'], 'source'>> {
  const [version, producers, consumers, filters, transitions] =
    await Promise.all([
      safeRun(runner, path, ['-version']),
      safeRun(runner, path, ['-query', 'producers']),
      safeRun(runner, path, ['-query', 'consumers']),
      safeRun(runner, path, ['-query', 'filters']),
      safeRun(runner, path, ['-query', 'transitions']),
    ]);
  const failures = [version, producers, consumers, filters, transitions].filter(
    (result) => result.exitCode !== 0,
  );
  return {
    available: failures.length === 0,
    path,
    version: parseVersion(combined(version), 'mlt'),
    error:
      failures.length === 0
        ? null
        : `${String(failures.length)} MLT queries failed`,
    producers: parseMltServices(combined(producers)),
    consumers: parseMltServices(combined(consumers)),
    filters: parseMltServices(combined(filters)),
    transitions: parseMltServices(combined(transitions)),
  };
}
