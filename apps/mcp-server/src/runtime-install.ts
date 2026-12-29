import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

import { APP_VERSION } from './version.js';
import { extractZip } from './zip.js';

const REPOSITORY = 'AMMIROSOH/Kdenlive-mcp';
const RELEASE_TAG_PREFIX = 'kdenlive-mcp-v';

export interface RuntimeInstallOptions {
  readonly baseUrl?: string;
  readonly version?: string;
  readonly platform?: 'windows' | 'linux';
  readonly arch?: string;
  readonly fetchImpl?: typeof fetch;
  readonly cosignCommand?: string;
  readonly skipExecutableCheck?: boolean;
}

export function runtimeDownloadBase(version: string = APP_VERSION): string {
  return `https://github.com/${REPOSITORY}/releases/download/${RELEASE_TAG_PREFIX}${version}`;
}

function findInstallRoot(): string {
  let current = resolve(import.meta.dirname);
  for (let depth = 0; depth < 5; depth += 1) {
    if (
      existsSync(join(current, 'app', 'dist', 'cli.js')) ||
      existsSync(join(current, 'kdenlive-mcp.cmd')) ||
      existsSync(join(current, 'kdenlive-mcp'))
    ) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(process.cwd());
}

async function download(
  url: string,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': `kdenlive-mcp/${APP_VERSION}` },
  });
  if (!response.ok) {
    throw new Error(`Download failed (${String(response.status)}): ${url}`);
  }
  return response;
}

function verifySigstoreBundle(
  archivePath: string,
  bundlePath: string,
  cosignCommand: string,
): void {
  const result = spawnSync(
    cosignCommand,
    [
      'verify-blob',
      '--bundle',
      bundlePath,
      '--certificate-identity-regexp',
      `^https://github\\.com/AMMIROSOH/Kdenlive-mcp/`,
      '--certificate-oidc-issuer',
      'https://token.actions.githubusercontent.com',
      archivePath,
    ],
    { shell: false, windowsHide: true, encoding: 'utf8' },
  );
  if (result.error !== undefined) {
    throw new Error(
      `Sigstore verification requires cosign: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    throw new Error(
      `Sigstore verification failed: ${result.stderr || result.stdout}`,
    );
  }
}

export async function installRuntime(
  args: readonly string[],
  options: RuntimeInstallOptions = {},
): Promise<number> {
  const destinationIndex = args.indexOf('--dest');
  const destination =
    destinationIndex >= 0 && args[destinationIndex + 1] !== undefined
      ? resolve(args[destinationIndex + 1] ?? '')
      : findInstallRoot();
  const baseUrlIndex = args.indexOf('--base-url');
  const baseUrl =
    baseUrlIndex >= 0 && args[baseUrlIndex + 1] !== undefined
      ? (args[baseUrlIndex + 1] ?? '')
      : (options.baseUrl ?? runtimeDownloadBase(options.version));
  const verifySigstore =
    args.includes('--verify-sigstore') || options.cosignCommand !== undefined;
  const platformName =
    options.platform ??
    (process.platform === 'win32'
      ? 'windows'
      : process.platform === 'linux'
        ? 'linux'
        : null);
  if (platformName === null) {
    throw new Error(`Unsupported platform: ${process.platform}`);
  }
  const arch = options.arch ?? process.arch;
  if (arch !== 'x64') {
    throw new Error(
      `Bundled runtimes are only published for x64; this machine is ${arch}`,
    );
  }
  const version = options.version ?? APP_VERSION;
  const extension = platformName === 'windows' ? 'zip' : 'tar.gz';
  const asset = `kdenlive-mcp-runtime-${version}-${platformName}-x64.${extension}`;
  const assetUrl = `${baseUrl.replace(/\/+$/u, '')}/${asset}`;
  const fetchImpl = options.fetchImpl ?? fetch;
  const checksumText = await (
    await download(`${assetUrl}.sha256`, fetchImpl)
  ).text();
  const expected = checksumText.trim().split(/\s+/u)[0]?.toLowerCase() ?? '';
  if (!/^[0-9a-f]{64}$/u.test(expected)) {
    throw new Error(`Invalid runtime checksum file for ${asset}`);
  }
  const archive = Buffer.from(
    await (await download(assetUrl, fetchImpl)).arrayBuffer(),
  );
  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== expected) {
    throw new Error(
      `Runtime checksum mismatch for ${asset}: expected ${expected}, got ${actual}`,
    );
  }
  const staging = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-runtime-'));
  const pending = join(destination, `.runtime-${randomUUID()}`);
  let backup: string | null = null;
  try {
    await writeFile(join(staging, asset), archive);
    if (verifySigstore) {
      const bundle = await (
        await download(`${assetUrl}.sigstore.json`, fetchImpl)
      ).arrayBuffer();
      const bundlePath = join(staging, `${asset}.sigstore.json`);
      await writeFile(bundlePath, Buffer.from(bundle));
      verifySigstoreBundle(
        join(staging, asset),
        bundlePath,
        options.cosignCommand ?? 'cosign',
      );
    }
    const extracted = join(staging, 'extracted');
    await mkdir(extracted, { recursive: true });
    if (platformName === 'windows') {
      await extractZip(archive, extracted);
    } else {
      const extraction = spawnSync('tar', ['-xzf', asset, '-C', extracted], {
        cwd: staging,
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
      });
      if (extraction.status !== 0) {
        throw new Error(
          `Failed to extract ${asset}: ${extraction.stderr || extraction.stdout}`,
        );
      }
    }
    const runtimeDirectory = join(extracted, 'runtime');
    const executable = join(
      runtimeDirectory,
      'bin',
      platformName === 'windows' ? 'melt.exe' : 'melt',
    );
    if (!existsSync(executable)) {
      throw new Error(`Runtime archive ${asset} did not contain ${executable}`);
    }
    if (options.skipExecutableCheck !== true) {
      const smoke = spawnSync(executable, ['-version'], {
        cwd: extracted,
        shell: false,
        windowsHide: true,
        encoding: 'utf8',
        env: {
          ...process.env,
          LD_LIBRARY_PATH: join(runtimeDirectory, 'lib'),
          MLT_REPOSITORY: join(runtimeDirectory, 'lib', 'mlt'),
          MLT_DATA: join(runtimeDirectory, 'share', 'mlt'),
          MLT_PROFILES_PATH: join(runtimeDirectory, 'share', 'mlt', 'profiles'),
          MLT_PRESETS_PATH: join(runtimeDirectory, 'share', 'mlt', 'presets'),
        },
      });
      if (smoke.status !== 0) {
        throw new Error(
          `Bundled runtime cannot run on this system (Linux requires glibc 2.38 or newer): ${smoke.stderr || smoke.stdout}`,
        );
      }
    }
    await mkdir(destination, { recursive: true });
    await rm(pending, { recursive: true, force: true });
    await cp(runtimeDirectory, pending, { recursive: true });
    const target = join(destination, 'runtime');
    if (existsSync(target)) {
      backup = join(destination, `.runtime-backup-${randomUUID()}`);
      await rename(target, backup);
    }
    try {
      await rename(pending, target);
    } catch (error) {
      if (backup !== null) await rename(backup, target).catch(() => undefined);
      throw error;
    }
    if (backup !== null) {
      await rm(backup, { recursive: true, force: true });
    }
    process.stdout.write(
      `Installed bundled runtime ${version} (sha256 ${actual}${verifySigstore ? ', Sigstore verified' : ', checksum-only integrity; pass --verify-sigstore to check the release attestation'}) to ${target}\n`,
    );
    return 0;
  } finally {
    await rm(pending, { recursive: true, force: true });
    await rm(staging, { recursive: true, force: true });
  }
}
