import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import process from 'node:process';

import { extractZip } from './zip.mjs';

function argument(name) {
  const index = process.argv.indexOf(name);
  if (index < 0 || process.argv[index + 1] === undefined) {
    throw new Error(`${name} is required`);
  }
  return resolve(process.argv[index + 1]);
}

const appStage = argument('--app');
const runtimeArchive = argument('--archive');
const keep = process.argv.includes('--keep');

function sanitizedEnvironment(workDirectory) {
  if (process.platform === 'win32') {
    const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
    return {
      SystemRoot: systemRoot,
      windir: systemRoot,
      PATH: `${join(systemRoot, 'System32')};${systemRoot}`,
      PATHEXT: '.EXE;.CMD;.BAT;.COM',
      TEMP: workDirectory,
      TMP: workDirectory,
      USERPROFILE: workDirectory,
      HOME: workDirectory,
    };
  }
  return {
    PATH: '/nonexistent',
    HOME: workDirectory,
    TMPDIR: workDirectory,
    LANG: 'C.UTF-8',
  };
}

function runNode(entry, args, environment, cwd) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd,
    env: environment,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 600_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `Command failed (${String(result.status)}): ${entry} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return `${result.stdout}\n${result.stderr}`;
}

async function findApplicationDirectory(stage) {
  if (existsSync(join(stage, 'app', 'dist', 'cli.js'))) return stage;
  for (const entry of await readdir(stage, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(stage, entry.name);
    if (existsSync(join(candidate, 'app', 'dist', 'cli.js'))) return candidate;
  }
  throw new Error(`No packaged application found under ${stage}`);
}

async function extractRuntimeArchive(archivePath, combined) {
  const bytes = readFileSync(archivePath);
  if (archivePath.endsWith('.zip')) {
    if (bytes.subarray(0, 4).toString('hex') !== '504b0304') {
      throw new Error('Runtime .zip is not a ZIP archive');
    }
    await extractZip(bytes, combined);
  } else if (archivePath.endsWith('.tar.gz')) {
    if (bytes.subarray(0, 2).toString('hex') !== '1f8b') {
      throw new Error('Runtime .tar.gz is not a gzip archive');
    }
    const extraction = spawnSync('tar', ['-xzf', archivePath, '-C', combined], {
      encoding: 'utf8',
    });
    if (extraction.status !== 0) {
      throw new Error(`tar failed: ${extraction.stderr || extraction.stdout}`);
    }
  } else {
    throw new Error(`Unsupported runtime archive: ${archivePath}`);
  }
  const runtimeDirectory = join(combined, 'runtime');
  if (!existsSync(join(runtimeDirectory, 'bin'))) {
    throw new Error('Runtime archive did not extract a runtime/bin directory');
  }
  return runtimeDirectory;
}

async function verifyArchiveManifest(runtimeDirectory) {
  const manifest = JSON.parse(
    readFileSync(join(runtimeDirectory, 'MANIFEST.json'), 'utf8'),
  );
  const actual = new Map();
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) {
        const name = relative(runtimeDirectory, path).replaceAll(
          String.fromCharCode(92),
          '/',
        );
        if (name === 'MANIFEST.json') continue;
        const data = readFileSync(path);
        actual.set(name, {
          size: data.length,
          sha256: createHash('sha256').update(data).digest('hex'),
        });
      }
    }
  }
  await visit(runtimeDirectory);
  for (const expected of manifest.files) {
    const found = actual.get(expected.path);
    if (
      found === undefined ||
      found.size !== expected.size ||
      found.sha256 !== expected.sha256
    ) {
      throw new Error(`Runtime manifest mismatch: ${expected.path}`);
    }
    actual.delete(expected.path);
  }
  if (actual.size > 0) {
    throw new Error(`Unmanifested runtime file: ${actual.keys().next().value}`);
  }
}

const work = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-bundle-test-'));
try {
  const application = await findApplicationDirectory(appStage);
  const combined = join(work, 'kdenlive-mcp');
  await mkdir(combined, { recursive: true });
  await cp(application, combined, { recursive: true });
  const runtimeDirectory = await extractRuntimeArchive(
    runtimeArchive,
    combined,
  );
  await verifyArchiveManifest(runtimeDirectory);
  const environment = sanitizedEnvironment(work);
  const entry = join(combined, 'app', 'dist', 'cli.js');

  const doctorOutput = runNode(
    entry,
    ['--doctor', '--json'],
    environment,
    work,
  );
  const doctor = JSON.parse(doctorOutput);
  if (doctor.ok !== true) {
    throw new Error(`Doctor failed: ${doctorOutput}`);
  }
  for (const [name, executable] of [
    ['ffmpeg', doctor.capabilities.ffmpeg],
    ['ffprobe', doctor.capabilities.ffprobe],
    ['melt', doctor.capabilities.mlt],
  ]) {
    if (executable.source !== 'bundled') {
      throw new Error(`${name} was not resolved from the bundled runtime`);
    }
    if (!resolve(executable.path).startsWith(resolve(combined, 'runtime'))) {
      throw new Error(
        `${name} resolved outside the bundle: ${executable.path}`,
      );
    }
  }
  const sourceCheck = doctor.checks.find(
    (check) => check.id === 'runtime-source',
  );
  if (!sourceCheck?.message.includes('bundled runtime')) {
    throw new Error(
      `Doctor did not report a bundled runtime: ${sourceCheck?.message}`,
    );
  }

  const renderAcceptance = join(
    combined,
    'app',
    'node_modules',
    '@kdenlive-mcp',
    'render-core',
    'dist',
    'acceptance-cli.js',
  );
  const renderOutput = runNode(renderAcceptance, [], environment, work);
  const mcpAcceptance = join(combined, 'app', 'dist', 'acceptance-cli.js');
  const mcpOutput = runNode(mcpAcceptance, [], environment, work);

  const renderReportPath = join(
    combined,
    'app',
    'node_modules',
    'artifacts',
    'milestone-3-acceptance',
    'acceptance-report.json',
  );
  const mcpReportPath = join(
    work,
    'artifacts',
    'milestone-4-acceptance',
    'acceptance-report.json',
  );
  const renderReport = JSON.parse(readFileSync(renderReportPath, 'utf8'));
  const mcpReport = JSON.parse(readFileSync(mcpReportPath, 'utf8'));
  const renderLogPath = renderReport.job?.logPath;
  if (typeof renderLogPath === 'string') {
    const renderLog = readFileSync(renderLogPath, 'utf8');
    if (/failed to load|requires a X11 environment/iu.test(renderLog)) {
      throw new Error(
        `Render log reported a runtime load failure: ${renderLog.slice(-1000)}`,
      );
    }
  }
  if (
    typeof mcpReport.previewBytes !== 'number' ||
    mcpReport.previewBytes < 1000
  ) {
    throw new Error(
      `MCP preview looks invalid (${String(mcpReport.previewBytes)} bytes)`,
    );
  }
  process.stdout.write(
    `${JSON.stringify(
      {
        platform: process.platform,
        doctor: {
          ok: doctor.ok,
          source: sourceCheck.message,
          runtime: {
            melt: doctor.capabilities.mlt.path,
            meltVersion: doctor.capabilities.mlt.version,
            ffmpeg: doctor.capabilities.ffmpeg.path,
            ffmpegVersion: doctor.capabilities.ffmpeg.version,
            ffprobe: doctor.capabilities.ffprobe.path,
          },
        },
        renderAcceptance: {
          jobStatus: renderReport.job?.status,
          verified: renderReport.verification?.valid,
          previews: Object.keys(renderReport.previews ?? {}),
        },
        mcpAcceptance: {
          previewBytes: mcpReport.previewBytes,
          valid: mcpReport.verification?.valid,
        },
        stdout: `${renderOutput.trim().split('\n').at(-1)}\n${mcpOutput.trim().split('\n').at(-1)}`,
      },
      null,
      2,
    )}\n`,
  );
  if (keep) process.stderr.write(`Kept test directory: ${work}\n`);
} finally {
  if (!keep) await rm(work, { recursive: true, force: true });
}
