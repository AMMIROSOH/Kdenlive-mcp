import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';

function argument(name) {
  const index = process.argv.indexOf(name);
  if (index < 0 || process.argv[index + 1] === undefined) {
    throw new Error(`${name} is required`);
  }
  return resolve(process.argv[index + 1]);
}

const appStage = argument('--app');
const runtimeStage = argument('--runtime');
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

async function findRuntimeDirectory(stage) {
  if (existsSync(join(stage, 'runtime', 'bin'))) return join(stage, 'runtime');
  if (existsSync(join(stage, 'bin')) && existsSync(join(stage, 'lib'))) {
    return stage;
  }
  for (const entry of await readdir(stage, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(stage, entry.name, 'runtime');
    if (existsSync(join(candidate, 'bin'))) return candidate;
  }
  throw new Error(`No runtime found under ${stage}`);
}

const work = await mkdtemp(join(tmpdir(), 'kdenlive-mcp-bundle-test-'));
try {
  const application = await findApplicationDirectory(appStage);
  const runtime = await findRuntimeDirectory(runtimeStage);
  const combined = join(work, 'kdenlive-mcp');
  await mkdir(combined, { recursive: true });
  await cp(application, combined, { recursive: true });
  await cp(runtime, join(combined, 'runtime'), { recursive: true });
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
