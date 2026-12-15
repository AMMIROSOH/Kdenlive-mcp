/**
 * Local media analysis helpers used by scripts/toolchain/cli.mjs.
 *
 * Everything here is deterministic and free of model round-trips: ffprobe for
 * metadata, ffmpeg silencedetect for gaps, auto-editor for the rough cut and
 * librosa for beat guides.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import process from 'node:process';

const MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mxf',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.wav',
  '.mp3',
  '.flac',
  '.m4a',
  '.aac',
  '.ogg',
]);

const KDENLIVE_ROOTS = [
  process.env.KDENLIVE_ROOT,
  join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Kdenlive'),
  join(
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    'Kdenlive',
  ),
].filter((candidate) => typeof candidate === 'string' && candidate.length > 0);

function pythonScriptsDir() {
  const python = process.env.PYTHON ?? 'python';
  const probe = spawnSync(
    python,
    ['-c', "import sysconfig; print(sysconfig.get_path('scripts', 'nt_user'))"],
    { encoding: 'utf8' },
  );
  if (probe.status !== 0) return undefined;
  const dir = probe.stdout.trim();
  return dir && existsSync(dir) ? dir : undefined;
}

function findTool(name) {
  const envOverride = process.env[`${name.toUpperCase()}_PATH`];
  if (envOverride && existsSync(envOverride)) return envOverride;
  for (const root of KDENLIVE_ROOTS) {
    const candidate = join(root, 'bin', `${name}.exe`);
    if (existsSync(candidate)) return candidate;
  }
  const fromPath = spawnSync(name, ['-version'], { encoding: 'utf8' });
  if (!fromPath.error) return name;
  const scriptsDir = pythonScriptsDir();
  if (scriptsDir) {
    const candidate = join(scriptsDir, `${name}.exe`);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function childEnv(tool) {
  const env = { ...process.env };
  const bin = tool.includes('\\') ? dirname(tool) : undefined;
  if (bin) env.PATH = `${bin};${env.PATH ?? ''}`;
  if (!env.FREI0R_PATH) {
    const frei0r = KDENLIVE_ROOTS.map((root) =>
      join(root, 'lib', 'frei0r-1'),
    ).find((candidate) => existsSync(candidate));
    if (frei0r) env.FREI0R_PATH = frei0r;
  }
  return env;
}

function capture(executable, args) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    env: childEnv(executable),
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function toNumber(value) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function listMedia(target, recurse) {
  const info = await stat(target);
  if (info.isFile()) return [target];
  const entries = await readdir(target, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = join(target, entry.name);
    if (entry.isDirectory() && recurse)
      files.push(...(await listMedia(full, recurse)));
    else if (
      entry.isFile() &&
      MEDIA_EXTENSIONS.has(extname(entry.name).toLowerCase())
    )
      files.push(full);
  }
  return files.sort();
}

function parseFps(rate) {
  if (!rate) return undefined;
  const [num, den] = rate.split('/').map(Number);
  if (!num || !den) return undefined;
  return { num, den, value: num / den };
}

function silencesFromStderr(stderr) {
  const spans = [];
  let start;
  for (const line of stderr.split(/\r?\n/u)) {
    const startMatch = /silence_start:\s*(-?\d+(?:\.\d+)?)/u.exec(line);
    if (startMatch) {
      start = Math.max(0, toNumber(startMatch[1]) ?? 0);
      continue;
    }
    const endMatch = /silence_end:\s*(-?\d+(?:\.\d+)?)/u.exec(line);
    if (endMatch && start !== undefined) {
      const end = toNumber(endMatch[1]) ?? start;
      spans.push({
        start: round(start),
        end: round(end),
        duration: round(end - start),
      });
      start = undefined;
    }
  }
  return spans;
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function keepRanges(silences, duration) {
  const keep = [];
  let cursor = 0;
  for (const span of silences) {
    if (span.start > cursor)
      keep.push({ start: round(cursor), end: round(span.start) });
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < duration)
    keep.push({ start: round(cursor), end: round(duration) });
  return keep.filter((range) => range.end - range.start > 0.001);
}

async function analyse(file, options) {
  const ffprobe = findTool('ffprobe');
  const ffmpeg = findTool('ffmpeg');
  const result = { file, path: resolve(file) };
  if (!ffprobe) {
    result.error = 'ffprobe not found';
    return result;
  }
  const probe = capture(ffprobe, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    file,
  ]);
  if (probe.code !== 0) {
    result.error = probe.stderr.trim() || 'ffprobe failed';
    return result;
  }
  const parsed = JSON.parse(probe.stdout);
  result.durationSec = round(Number.parseFloat(parsed.format?.duration ?? '0'));
  result.sizeBytes =
    Number.parseInt(parsed.format?.size ?? '0', 10) || undefined;
  result.streams = (parsed.streams ?? []).map((stream) => ({
    type: stream.codec_type,
    codec: stream.codec_name,
    width: stream.width,
    height: stream.height,
    fps:
      stream.r_frame_rate === '0/0' ? undefined : parseFps(stream.r_frame_rate),
    sampleRate: stream.sample_rate ? Number(stream.sample_rate) : undefined,
    channels: stream.channels,
  }));
  const video = result.streams.find((stream) => stream.type === 'video');
  if (video?.fps) result.fps = { num: video.fps.num, den: video.fps.den };

  const audio = result.streams.find((stream) => stream.type === 'audio');
  if (options.beats && audio) {
    const guides = join(
      options.outDir,
      `${basename(file, extname(file))}.beats.txt`,
    );
    const markers = join(
      options.outDir,
      `${basename(file, extname(file))}.markers.json`,
    );
    const outcome = runBeats(
      result.path,
      guides,
      markers,
      options.fps,
      options.bpm,
    );
    if (outcome.code === 0 && existsSync(guides)) {
      result.beats = {
        guides,
        markers: existsSync(markers) ? markers : undefined,
      };
    } else {
      result.beatsWarning =
        outcome.stderr.trim().split('\n').at(-1) ??
        'beat detection produced no guides';
    }
  }

  if (!audio || !ffmpeg) {
    result.silences = [];
    result.keep = [{ start: 0, end: result.durationSec }];
    return result;
  }

  const detect = capture(ffmpeg, [
    '-hide_banner',
    '-nostats',
    '-vn',
    '-i',
    file,
    '-af',
    `silencedetect=noise=${options.noiseDb}dB:d=${options.minSilence}`,
    '-f',
    'null',
    '-',
  ]);
  result.silences = silencesFromStderr(detect.stderr);
  result.keep = keepRanges(result.silences, result.durationSec);
  result.silenceParams = {
    noiseDb: options.noiseDb,
    minSilenceSec: options.minSilence,
  };
  return result;
}

function runBeats(input, guides, markers, fps, bpm) {
  const python = process.env.PYTHON ?? 'python';
  const script = join(import.meta.dirname, 'beat_guides.py');
  const args = [script, '--input', input, '--out', guides, '--json', markers];
  if (fps) args.push('--fps', String(fps));
  if (bpm) args.push('--bpm', String(bpm));
  return capture(python, args);
}

export async function preprocess(argv) {
  const options = {
    outDir: undefined,
    roughCut: false,
    beats: false,
    recurse: false,
    noiseDb: -30,
    minSilence: 0.5,
    fps: undefined,
    bpm: undefined,
  };
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[(index += 1)];
    switch (arg) {
      case '--out':
        options.outDir = next();
        break;
      case '--rough-cut':
        options.roughCut = true;
        break;
      case '--beats':
        options.beats = true;
        break;
      case '--recurse':
        options.recurse = true;
        break;
      case '--noise-db':
        options.noiseDb = Number(next());
        break;
      case '--min-silence':
        options.minSilence = Number(next());
        break;
      case '--fps':
        options.fps = Number(next());
        break;
      case '--bpm':
        options.bpm = Number(next());
        break;
      default:
        if (arg.startsWith('--')) {
          process.stderr.write(`Unknown option: ${arg}\n`);
          return 1;
        }
        positional.push(arg);
    }
  }

  const target = positional[0];
  if (!target) {
    process.stderr.write(
      'Usage: cli.mjs preprocess <file-or-directory> [--out <dir>] [--rough-cut] [--beats] [--recurse]\n',
    );
    return 1;
  }
  if (!existsSync(target)) {
    process.stderr.write(`Path not found: ${target}\n`);
    return 1;
  }

  const mediaRoot = (await stat(target)).isFile()
    ? dirname(resolve(target))
    : resolve(target);
  options.outDir = resolve(options.outDir ?? join(mediaRoot, '.analysis'));
  await mkdir(options.outDir, { recursive: true });

  const files = await listMedia(resolve(target), options.recurse);
  if (files.length === 0) {
    process.stderr.write('No supported media files found.\n');
    return 1;
  }

  const analyses = [];
  for (const file of files) {
    process.stdout.write(`analysing ${basename(file)}\n`);
    const analysis = await analyse(file, options);
    analysis.name = basename(file, extname(file));
    analyses.push(analysis);
    await writeFile(
      join(options.outDir, `${analysis.name}.analysis.json`),
      `${JSON.stringify(analysis, null, 2)}\n`,
      'utf8',
    );
  }

  await writeFile(
    join(options.outDir, 'analysis.json'),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), files: analyses }, null, 2)}\n`,
    'utf8',
  );

  if (options.roughCut) {
    const autoEditor = findTool('auto-editor');
    if (!autoEditor) {
      process.stderr.write(
        'auto-editor not found. Install it with: python -m pip install --user auto-editor\n',
      );
    } else {
      const cutDir = join(options.outDir, 'roughcut');
      await mkdir(cutDir, { recursive: true });
      for (const analysis of analyses) {
        const hasVideo = analysis.streams?.some(
          (stream) => stream.type === 'video',
        );
        if (!hasVideo) continue;
        const output = join(cutDir, `${analysis.name}.mlt`);
        const result = capture(autoEditor, [
          analysis.path,
          '-ex',
          'shotcut',
          '-o',
          output,
          '--no-open',
          '--edit',
          `audio:threshold=${options.noiseDb}dB`,
          '--margin',
          '0.2s',
          '--smooth',
          '0.2s,0.1s',
        ]);
        if (result.code === 0) {
          process.stdout.write(`rough cut -> ${output}\n`);
        } else {
          process.stderr.write(
            `auto-editor failed for ${basename(analysis.path)}: ${result.stderr.trim().split('\n').at(-1) ?? 'unknown error'}\n`,
          );
        }
      }
    }
  }

  process.stdout.write(`analysis written to ${options.outDir}\n`);
  return 0;
}

export async function beatGuides(here, argv) {
  const options = {
    input: undefined,
    out: undefined,
    json: undefined,
    fps: 25,
    bpm: 0,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => argv[(index += 1)];
    switch (arg) {
      case '--out':
        options.out = next();
        break;
      case '--json':
        options.json = next();
        break;
      case '--fps':
        options.fps = Number(next());
        break;
      case '--bpm':
        options.bpm = Number(next());
        break;
      default:
        if (arg.startsWith('--')) {
          process.stderr.write(`Unknown option: ${arg}\n`);
          return 1;
        }
        options.input = arg;
    }
  }
  if (!options.input) {
    process.stderr.write(
      'Usage: cli.mjs beats <audio> [--out <txt>] [--json <json>] [--fps 25]\n',
    );
    return 1;
  }
  const base = join(
    dirname(resolve(options.input)),
    basename(options.input, extname(options.input)),
  );
  const args = [
    join(here, 'beat_guides.py'),
    '--input',
    options.input,
    '--fps',
    String(options.fps),
  ];
  args.push('--out', options.out ?? `${base}.beats.txt`);
  if (options.json) args.push('--json', options.json);
  if (options.bpm) args.push('--bpm', String(options.bpm));
  const python = process.env.PYTHON ?? 'python';
  const result = spawnSync(python, args, { stdio: 'inherit' });
  if (result.error?.code === 'ENOENT') {
    process.stderr.write('python was not found in PATH.\n');
    return 1;
  }
  return result.status ?? 1;
}

export { findTool, KDENLIVE_ROOTS };
