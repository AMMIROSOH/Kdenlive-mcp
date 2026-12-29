import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';

import { APP_VERSION } from './version.js';

const REPOSITORY = 'AMMIROSOH/Kdenlive-mcp';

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

async function download(url: string): Promise<Response> {
  const response = await fetch(url, {
    headers: { 'User-Agent': `kdenlive-mcp/${APP_VERSION}` },
  });
  if (!response.ok) {
    throw new Error(`Download failed (${String(response.status)}): ${url}`);
  }
  return response;
}

export async function installRuntime(args: readonly string[]): Promise<number> {
  const destinationIndex = args.indexOf('--dest');
  const destination =
    destinationIndex >= 0 && args[destinationIndex + 1] !== undefined
      ? resolve(args[destinationIndex + 1] ?? '')
      : findInstallRoot();
  const platform =
    process.platform === 'win32'
      ? 'windows'
      : process.platform === 'linux'
        ? 'linux'
        : null;
  if (platform === null) {
    throw new Error(`Unsupported platform: ${process.platform}`);
  }
  const extension = platform === 'windows' ? 'zip' : 'tar.gz';
  const asset = `kdenlive-mcp-runtime-${APP_VERSION}-${platform}-x64.${extension}`;
  const baseUrl = `https://github.com/${REPOSITORY}/releases/download/v${APP_VERSION}/${asset}`;
  const checksumText = await (await download(`${baseUrl}.sha256`)).text();
  const expected = checksumText.trim().split(/\s+/u)[0]?.toLowerCase() ?? '';
  if (!/^[0-9a-f]{64}$/u.test(expected)) {
    throw new Error(`Invalid runtime checksum file for ${asset}`);
  }
  const archive = Buffer.from(await (await download(baseUrl)).arrayBuffer());
  const actual = createHash('sha256').update(archive).digest('hex');
  if (actual !== expected) {
    throw new Error(
      `Runtime checksum mismatch for ${asset}: expected ${expected}, got ${actual}`,
    );
  }
  const staging = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-runtime-'));
  try {
    await writeFile(join(staging, asset), archive);
    const extraction = spawnSync('tar', ['-xf', asset, '-C', '.'], {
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
    const extracted = join(staging, 'runtime');
    const executable = join(
      extracted,
      'bin',
      platform === 'windows' ? 'melt.exe' : 'melt',
    );
    if (!existsSync(executable)) {
      throw new Error(`Runtime archive ${asset} did not contain ${executable}`);
    }
    const target = join(destination, 'runtime');
    await rm(target, { recursive: true, force: true });
    await mkdir(destination, { recursive: true });
    await cp(extracted, target, { recursive: true });
    process.stdout.write(
      `Installed bundled runtime ${APP_VERSION} (sha256 ${actual}) to ${target}\n`,
    );
    return 0;
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
