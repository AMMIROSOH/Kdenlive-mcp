import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

import { extractZip } from './zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(
  await readFile(join(root, 'config', 'windows-ffmpeg.json'), 'utf8'),
);
function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1];
}
const output = resolve(
  root,
  argument('--output', 'artifacts/vendor/ffmpeg-win64'),
);
const archiveArgument = argument('--archive', undefined);
const archivePath = resolve(
  root,
  archiveArgument ?? join('artifacts', 'vendor', 'ffmpeg-win64-download.zip'),
);

async function loadArchive() {
  if (existsSync(archivePath)) {
    return await readFile(archivePath);
  }
  const response = await globalThis.fetch(config.archiveUrl, {
    headers: { 'User-Agent': 'kdenlive-mcp-runtime-fetch' },
  });
  if (!response.ok) {
    throw new Error(`Download failed (${String(response.status)})`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  await mkdir(dirname(archivePath), { recursive: true });
  await writeFile(archivePath, bytes);
  return bytes;
}

const bytes = await loadArchive();
const digest = createHash('sha256').update(bytes).digest('hex');
if (digest !== config.archiveSha256) {
  throw new Error(
    `FFmpeg archive checksum mismatch: expected ${config.archiveSha256}, got ${digest}`,
  );
}
const staging = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-ffmpeg-'));
try {
  await extractZip(bytes, staging);
  const entries = await readdir(staging, { withFileTypes: true });
  const inner = entries.find((entry) => entry.isDirectory());
  if (inner === undefined)
    throw new Error('FFmpeg archive has no root directory');
  const packageRoot = join(staging, inner.name);
  const bin = join(packageRoot, 'bin');
  if (!existsSync(join(bin, 'ffmpeg.exe'))) {
    throw new Error('FFmpeg archive does not contain bin/ffmpeg.exe');
  }
  await mkdir(output, { recursive: true });
  for (const entry of await readdir(bin)) {
    if (entry !== 'ffplay.exe') {
      await cp(join(bin, entry), join(output, entry));
    }
  }
  const license = join(packageRoot, 'LICENSE.txt');
  if (!existsSync(license))
    throw new Error('FFmpeg archive has no LICENSE.txt');
  await cp(license, join(output, 'LICENSE.txt'));
  await writeFile(
    join(output, 'SOURCE.json'),
    `${JSON.stringify(
      {
        ...config,
        archiveSha256: config.archiveSha256,
        file: basename(archivePath),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  process.stdout.write(`${output}\n`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
