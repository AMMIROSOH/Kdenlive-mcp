import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { installRuntime, runtimeDownloadBase } from './runtime-install.js';
import { createZip, extractZip } from './zip.js';

const roots: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map(async (root) => {
      await rm(root, { recursive: true, force: true });
    }),
  );
  await Promise.all(
    servers.splice(0).map(
      async (server) =>
        await new Promise<void>((resolvePromise) => {
          server.close(() => resolvePromise());
        }),
    ),
  );
});

function runtimeZip(content: string): Buffer {
  const entries = ['melt.exe', 'ffmpeg.exe', 'ffprobe.exe'].map((name) => ({
    path: `runtime/bin/${name}`,
    data: Buffer.from(content),
  }));
  entries.push({
    path: 'runtime/PROVENANCE.json',
    data: Buffer.from('{"schemaVersion":1}'),
  });
  return createZip(entries);
}

async function startServer(
  files: Map<string, Buffer>,
): Promise<{ url: string; update: (files: Map<string, Buffer>) => void }> {
  let current = files;
  const server = createServer((request, response) => {
    const body = current.get(request.url ?? '');
    if (body === undefined) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    response.writeHead(200);
    response.end(body);
  });
  servers.push(server);
  await new Promise<void>((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Server did not bind');
  }
  return {
    url: `http://127.0.0.1:${String(address.port)}/releases/download/kdenlive-mcp-v1.3.0`,
    update: (next) => {
      current = next;
    },
  };
}

function releaseFiles(
  archive: Buffer,
  checksumOverride?: string,
): Map<string, Buffer> {
  const checksum =
    checksumOverride ?? createHash('sha256').update(archive).digest('hex');
  return new Map([
    [
      '/releases/download/kdenlive-mcp-v1.3.0/kdenlive-mcp-runtime-1.3.0-windows-x64.zip',
      archive,
    ],
    [
      '/releases/download/kdenlive-mcp-v1.3.0/kdenlive-mcp-runtime-1.3.0-windows-x64.zip.sha256',
      Buffer.from(`${checksum}  kdenlive-mcp-runtime-1.3.0-windows-x64.zip\n`),
    ],
  ]);
}

describe('runtime install', () => {
  it('uses the kdenlive-mcp-v release tag convention', () => {
    expect(runtimeDownloadBase('1.3.0')).toBe(
      'https://github.com/AMMIROSOH/Kdenlive-mcp/releases/download/kdenlive-mcp-v1.3.0',
    );
  });

  it('rejects unsupported architectures', async () => {
    const destination = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-install-'));
    roots.push(destination);
    await expect(
      installRuntime(['--dest', destination], {
        platform: 'linux',
        arch: 'arm64',
      }),
    ).rejects.toThrow('only published for x64');
  });

  it('downloads, checks, extracts, and atomically replaces a runtime', async () => {
    const destination = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-install-'));
    roots.push(destination);
    const firstArchive = runtimeZip('first');
    const server = await startServer(releaseFiles(firstArchive));
    await expect(
      installRuntime(['--dest', destination], {
        baseUrl: server.url,
        version: '1.3.0',
        platform: 'windows',
        arch: 'x64',
        skipExecutableCheck: true,
      }),
    ).resolves.toBe(0);
    expect(
      (
        await readFile(join(destination, 'runtime', 'bin', 'melt.exe'))
      ).toString('utf8'),
    ).toBe('first');

    const secondArchive = runtimeZip('second');
    server.update(releaseFiles(secondArchive));
    await expect(
      installRuntime(['--dest', destination], {
        baseUrl: server.url,
        version: '1.3.0',
        platform: 'windows',
        arch: 'x64',
        skipExecutableCheck: true,
      }),
    ).resolves.toBe(0);
    expect(
      (
        await readFile(join(destination, 'runtime', 'bin', 'melt.exe'))
      ).toString('utf8'),
    ).toBe('second');
  });

  it('keeps the existing runtime intact when the checksum mismatches', async () => {
    const destination = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-install-'));
    roots.push(destination);
    const goodArchive = runtimeZip('good');
    const server = await startServer(releaseFiles(goodArchive));
    await installRuntime(['--dest', destination], {
      baseUrl: server.url,
      version: '1.3.0',
      platform: 'windows',
      arch: 'x64',
      skipExecutableCheck: true,
    });
    server.update(releaseFiles(runtimeZip('tampered'), '0'.repeat(64)));
    await expect(
      installRuntime(['--dest', destination], {
        baseUrl: server.url,
        version: '1.3.0',
        platform: 'windows',
        arch: 'x64',
        skipExecutableCheck: true,
      }),
    ).rejects.toThrow('checksum mismatch');
    expect(
      (
        await readFile(join(destination, 'runtime', 'bin', 'melt.exe'))
      ).toString('utf8'),
    ).toBe('good');
  });

  it('rejects ZIP path traversal entries', async () => {
    const target = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-unzip-'));
    roots.push(target);
    const archive = createZip([
      { path: '../escaped.txt', data: Buffer.from('nope') },
    ]);
    await expect(extractZip(archive, target)).rejects.toThrow(
      'Unsafe ZIP entry path',
    );
  });
});
