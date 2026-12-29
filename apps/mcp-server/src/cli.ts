#!/usr/bin/env node
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { runDoctor } from './doctor.js';
import { APP_VERSION } from './version.js';

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
}

function argumentsFor(name: string): string[] {
  const values: string[] = [];
  for (let index = 0; index < process.argv.length; index += 1) {
    const value = process.argv[index + 1];
    if (process.argv[index] === name && value !== undefined) values.push(value);
  }
  return values;
}

async function main(): Promise<void> {
  if (process.argv[2] === 'runtime' && process.argv[3] === 'install') {
    const { installRuntime } = await import('./runtime-install.js');
    process.exitCode = await installRuntime(process.argv.slice(4));
    return;
  }
  if (process.argv.includes('--version')) {
    process.stdout.write(`kdenlive-mcp ${APP_VERSION}\n`);
    return;
  }
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    process.stdout.write(`Kdenlive MCP ${APP_VERSION}

Usage: kdenlive-mcp [options]

  --root <path>       Allowed project/media root; may be repeated (default: current directory)
  --state <path>      Durable server state directory
  --client-id <id>    Stable stdio ownership identity
  --http              Use authenticated loopback Streamable HTTP
  --port <number>     HTTP port (default: operating-system assigned)
  --token-file <path> HTTP bearer-token file
  --studio            Start the read-only browser studio (prints one localhost URL)
  --studio-port <n>   Studio port (default: 7600, random if busy)
  --doctor            Probe Node, MLT, FFmpeg, services, and codecs
  runtime install     Download the pinned runtime archive (SHA-256 checked; --verify-sigstore adds cosign, --dest overrides target)
  --version           Print the version
  --help              Print this help
`);
    return;
  }
  if (process.argv.includes('--doctor')) {
    const report = await runDoctor();
    const output = process.argv.includes('--json')
      ? report
      : {
          schemaVersion: report.schemaVersion,
          ok: report.ok,
          checks: report.checks,
          runtime: {
            source: report.checks.find((check) => check.id === 'runtime-source')
              ?.message,
            ffmpeg: {
              path: report.capabilities.ffmpeg.path,
              version: report.capabilities.ffmpeg.version,
              source: report.capabilities.ffmpeg.source,
            },
            ffprobe: {
              path: report.capabilities.ffprobe.path,
              version: report.capabilities.ffprobe.version,
              source: report.capabilities.ffprobe.source,
            },
            melt: {
              path: report.capabilities.mlt.path,
              version: report.capabilities.mlt.version,
              source: report.capabilities.mlt.source,
            },
          },
        };
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    if (!report.ok) process.exitCode = 1;
    return;
  }
  const [
    { createBearerToken, startHttpServer },
    { createMcpServer },
    { WorkspaceService },
  ] = await Promise.all([
    import('./http.js'),
    import('./server.js'),
    import('./workspace.js'),
  ]);
  const allowedRoots = argumentsFor('--root').map((root) => resolve(root));
  if (allowedRoots.length === 0) allowedRoots.push(resolve(process.cwd()));
  const allowedRoot = allowedRoots[0]!;
  const stateRoot = resolve(
    argument('--state') ?? join(allowedRoot, '.kdenlive-mcp'),
  );
  await mkdir(stateRoot, { recursive: true });
  const workspace = await WorkspaceService.create({
    allowedRoots,
    stateRoot,
  });
  let closeStudio: (() => Promise<void>) | undefined;
  if (process.argv.includes('--studio')) {
    const { startStudioServer, studioUrl, closeStudioServer } =
      await import('./studio-server.js');
    const tokenPath = resolve(join(stateRoot, 'studio-token'));
    let studioToken: string;
    try {
      studioToken = (await readFile(tokenPath, 'utf8')).trim();
    } catch {
      studioToken = await createBearerToken(tokenPath);
    }
    const requestedPort = Number(argument('--studio-port') ?? 7600);
    const studioServer = await startStudioServer({
      workspace,
      token: studioToken,
      port:
        Number.isInteger(requestedPort) && requestedPort >= 0
          ? requestedPort
          : 7600,
    });
    process.stderr.write(
      `Kdenlive MCP Studio (read-only) listening on ${studioUrl(studioServer, studioToken)}\n`,
    );
    closeStudio = async () => {
      await closeStudioServer(studioServer);
    };
  }
  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (closeStudio !== undefined) await closeStudio();
    await workspace.close();
    process.exitCode = 0;
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  if (process.argv.includes('--http')) {
    const tokenPath = resolve(
      argument('--token-file') ?? join(stateRoot, 'http-token'),
    );
    let token: string;
    try {
      token = (await readFile(tokenPath, 'utf8')).trim();
    } catch {
      token = await createBearerToken(tokenPath);
    }
    const port = Number(argument('--port') ?? 0);
    const server = await startHttpServer({ workspace, token, port });
    const address = server.address();
    process.stderr.write(
      `Kdenlive MCP HTTP listening on ${typeof address === 'object' && address !== null ? String(address.port) : String(address)}; token: ${tokenPath}\n`,
    );
    return;
  }

  const clientId = argument('--client-id') ?? 'stdio-client';
  const server = createMcpServer({ workspace, clientId });
  const transport = new StdioServerTransport();
  transport.onclose = () => {
    void shutdown();
  };
  process.stdin.once('end', () => {
    void shutdown();
  });
  process.stdin.once('close', () => {
    void shutdown();
  });
  await server.connect(transport);
}

await main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
});
