import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export type RuntimeExecutableName = 'ffmpeg' | 'ffprobe' | 'melt';

export type RuntimeSource =
  | 'bundled'
  | 'environment'
  | 'kdenlive-root'
  | 'standard-directory'
  | 'path'
  | 'missing';

export interface BundledRuntime {
  readonly root: string;
  readonly bin: string;
  readonly executables: Readonly<Record<RuntimeExecutableName, string>>;
}

export interface RuntimeDiscoveryOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
  readonly startDirectories?: readonly string[];
}

const EXECUTABLES: readonly RuntimeExecutableName[] = [
  'ffmpeg',
  'ffprobe',
  'melt',
];

function executableFileName(
  name: RuntimeExecutableName,
  platform: NodeJS.Platform,
): string {
  return platform === 'win32' ? `${name}.exe` : name;
}

function bundledRuntimeAt(
  root: string,
  platform: NodeJS.Platform,
): BundledRuntime | null {
  const bin = join(root, 'bin');
  const executables = {} as Record<RuntimeExecutableName, string>;
  for (const name of EXECUTABLES) {
    const candidate = join(bin, executableFileName(name, platform));
    if (!existsSync(candidate)) return null;
    executables[name] = candidate;
  }
  return { root, bin, executables };
}

export function findBundledRuntime(
  options: RuntimeDiscoveryOptions = {},
): BundledRuntime | null {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const candidates: string[] = [];
  const explicit = env.KDENLIVE_MCP_RUNTIME?.trim();
  if (explicit?.toLowerCase() === 'host') return null;
  if (explicit !== undefined && explicit !== '') {
    const resolved = resolve(explicit);
    candidates.push(resolved, join(resolved, 'runtime'));
  }
  const starts = new Set<string>();
  for (const directory of options.startDirectories ?? []) {
    if (directory !== '') starts.add(resolve(directory));
  }
  if (options.startDirectories === undefined) {
    starts.add(resolve(import.meta.dirname));
  }
  for (const start of starts) {
    let current = start;
    for (let depth = 0; depth < 8; depth += 1) {
      candidates.push(join(current, 'runtime'));
      if (basename(current).toLowerCase() === 'runtime')
        candidates.push(current);
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seen.has(key)) continue;
    seen.add(key);
    const found = bundledRuntimeAt(candidate, platform);
    if (found !== null) return found;
  }
  return null;
}

export function bundledRuntimeRootForExecutable(
  executable: string,
): string | null {
  const directory = dirname(resolve(executable));
  if (basename(directory).toLowerCase() !== 'bin') return null;
  const root = dirname(directory);
  if (
    existsSync(join(root, 'lib', 'mlt')) &&
    existsSync(join(root, 'share', 'mlt'))
  )
    return root;
  return null;
}

export function bundledRuntimeEnvironment(
  executable: string,
): Record<string, string> {
  const root = bundledRuntimeRootForExecutable(executable);
  if (root === null) return {};
  const bin = join(root, 'bin');
  const lib = join(root, 'lib');
  const mltData = join(root, 'share', 'mlt');
  const environment: Record<string, string> = {
    MLT_REPOSITORY: join(lib, 'mlt'),
    MLT_DATA: mltData,
    MLT_PROFILES_PATH: join(mltData, 'profiles'),
    MLT_PRESETS_PATH: join(mltData, 'presets'),
    QT_PLUGIN_PATH: process.platform === 'win32' ? bin : join(root, 'plugins'),
  };
  if (process.platform !== 'win32') {
    environment.LD_LIBRARY_PATH = lib;
    environment.QT_QPA_PLATFORM = 'offscreen';
    environment.DISPLAY = ':0';
    const fontConfig = join(root, 'etc', 'fonts', 'fonts.conf');
    if (existsSync(fontConfig)) {
      environment.FONTCONFIG_FILE = fontConfig;
      environment.XDG_DATA_HOME = join(root, 'share');
      environment.XDG_CACHE_HOME = '/tmp';
    }
  }
  return environment;
}
