import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(
  await readFile(join(root, 'package.json'), 'utf8'),
);

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : process.argv[index + 1];
}

const platformArgument = argument('--platform', process.platform);
const platform =
  platformArgument === 'win32'
    ? 'windows'
    : platformArgument === 'linux'
      ? 'linux'
      : platformArgument;
if (platform !== 'windows' && platform !== 'linux') {
  throw new Error('--platform must be windows or linux');
}
const insideContainer = process.argv.includes('--inside-container');
const useDocker = process.argv.includes('--docker');
const skipVerify = process.argv.includes('--skip-verify');
const output = resolve(root, argument('--output', 'artifacts/release'));
const archiveName = `kdenlive-mcp-runtime-${packageJson.version}-${platform}-x64`;
const stage = join(output, `${archiveName}-stage`);
const runtimeDir = join(stage, 'runtime');
const isWindows = platform === 'windows';

if (useDocker && !isWindows && !insideContainer) {
  const dockerfile = join(root, 'scripts', 'runtime-builder.Dockerfile');
  const image = 'kdenlive-mcp-runtime-builder:ubuntu24.04';
  const existing = spawnSync('docker', ['image', 'inspect', image], {
    stdio: 'ignore',
  });
  if (existing.status !== 0) {
    const build = spawnSync(
      'docker',
      ['build', '-t', image, '-f', dockerfile, join(root, 'scripts')],
      { stdio: 'inherit' },
    );
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
  const relativeOutput = relative(root, output).replaceAll('\\', '/');
  const result = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '-v',
      `${root}:/repo`,
      '-w',
      '/repo',
      image,
      'bash',
      '-lc',
      `node scripts/bundle-runtime.mjs --platform linux --inside-container --output ${JSON.stringify(relativeOutput)}`,
    ],
    { stdio: 'inherit' },
  );
  process.exit(result.status ?? 1);
}

if (useDocker && !isWindows && insideContainer) {
  throw new Error(
    '--docker must be used from the host, not inside the container',
  );
}

const MLT_MODULES = ['core', 'avformat', 'qt6', 'xml', 'plus'];

const WINDOWS_SYSTEM_DLL =
  /^(?:api-ms-win-.*|ext-ms-win-.*|kernel32|kernelbase|ntdll|user32|gdi32|shell32|shlwapi|ole32|oleaut32|advapi32|ws2_32|winmm|imm32|comdlg32|version|ucrtbase|msvcp\d|vcruntime\d|bcrypt|crypt32|mswsock|netapi32|userenv|uxtheme|dwmapi|dnsapi|iphlpapi|mpr|psapi|secur32|setupapi|winspool|wtsapi32|dbghelp|combase|rpcrt4|shcore|mscms|d3d9|dxgi|d3d11|opengl32|glu32|winhttp|credui|normaliz|wldap32|msimg32|wininet|oleacc|powrprof|propsys|wintrust|ntasn1|ncrypt|winscard|avrt|mfplat|mf|mfuuid|ksuser|strmiids|quartz|vfw32|olepro32|odbc32|odbccp32|wsock32|usp10|gdiplus|msdmo|devenum|cfgmgr32|dxva2|evr|mfreadwrite|dwrite|d2d1|d3d12|comctl32|uxtheme|winconsole|windowscodecs|dbgeng|mscoree|authz|avicap32)$/iu;

const LINUX_SYSTEM_LIBRARY =
  /^(?:ld-linux|linux-vdso|libc\.so|libm\.so|libpthread\.so|libdl\.so|librt\.so|libresolv\.so|libutil\.so|libnsl\.so|libanl\.so|libBrokenLocale\.so|libthread_db\.so)/u;

function runCapture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
  if (result.error !== undefined) throw result.error;
  return result;
}

function runtimeEnvironment(runtimePath) {
  const environment =
    platform === 'windows'
      ? (() => {
          const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
          return {
            SystemRoot: systemRoot,
            windir: systemRoot,
            PATH: `${join(systemRoot, 'System32')};${systemRoot}`,
            PATHEXT: '.EXE;.CMD;.BAT;.COM',
            TEMP: process.env.TEMP ?? join(systemRoot, 'Temp'),
            TMP: process.env.TMP ?? join(systemRoot, 'Temp'),
          };
        })()
      : {
          PATH: '',
          LANG: 'C.UTF-8',
          LD_LIBRARY_PATH: join(runtimePath, 'lib'),
          QT_QPA_PLATFORM: 'offscreen',
          FONTCONFIG_FILE: join(runtimePath, 'etc', 'fonts', 'fonts.conf'),
          XDG_DATA_HOME: join(runtimePath, 'share'),
          XDG_CACHE_HOME: '/tmp',
        };
  return {
    ...environment,
    MLT_REPOSITORY: join(runtimePath, 'lib', 'mlt'),
    MLT_DATA: join(runtimePath, 'share', 'mlt'),
    MLT_PROFILES_PATH: join(runtimePath, 'share', 'mlt', 'profiles'),
    MLT_PRESETS_PATH: join(runtimePath, 'share', 'mlt', 'presets'),
    QT_PLUGIN_PATH:
      platform === 'windows'
        ? join(runtimePath, 'bin')
        : join(runtimePath, 'plugins'),
  };
}

function executable(runtimePath, name) {
  return join(
    runtimePath,
    'bin',
    platform === 'windows' ? `${name}.exe` : name,
  );
}

async function listFiles(directory, base = directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(path, base)));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}

async function hashFile(path) {
  return createHash('sha256')
    .update(await readFile(path))
    .digest('hex');
}

async function directorySize(directory) {
  let total = 0;
  for (const file of await listFiles(directory)) {
    total += (await stat(file)).size;
  }
  return total;
}

function parseVersion(output, product) {
  const patterns = {
    ffmpeg: /ffmpeg version\s+([^\s]+)/iu,
    ffprobe: /ffprobe version\s+([^\s]+)/iu,
    mlt: /melt(?:\.exe)?\s+([0-9]+(?:\.[0-9]+){1,3})/iu,
  };
  return patterns[product].exec(output)?.[1] ?? null;
}

function ffmpegLicenseInfo(buildConfiguration) {
  const gpl = /--enable-gpl\b/u.test(buildConfiguration);
  const version3 = /--enable-version3\b/u.test(buildConfiguration);
  const nonfree = /--enable-nonfree\b/u.test(buildConfiguration);
  const license = gpl
    ? version3
      ? 'GPL-3.0-or-later'
      : 'GPL-2.0-or-later'
    : 'LGPL-2.1-or-later';
  return { license, gpl, version3, nonfree };
}

function readPeImports(path) {
  const buffer = readFileSync(path);
  if (buffer.length < 64 || buffer.toString('latin1', 0, 2) !== 'MZ') return [];
  const pe = buffer.readUInt32LE(0x3c);
  if (
    pe + 24 > buffer.length ||
    buffer.toString('latin1', pe, pe + 4) !== 'PE\0\0'
  ) {
    return [];
  }
  const numberOfSections = buffer.readUInt16LE(pe + 6);
  const sizeOfOptionalHeader = buffer.readUInt16LE(pe + 20);
  const optional = pe + 24;
  const magic = buffer.readUInt16LE(optional);
  const dataDirectoryStart = optional + (magic === 0x20b ? 112 : 96);
  if (dataDirectoryStart + 16 > buffer.length) return [];
  const importRva = buffer.readUInt32LE(dataDirectoryStart + 8);
  if (importRva === 0) return [];
  const sections = [];
  const sectionStart = optional + sizeOfOptionalHeader;
  for (let index = 0; index < numberOfSections; index += 1) {
    const offset = sectionStart + index * 40;
    if (offset + 40 > buffer.length) break;
    const virtualSize = buffer.readUInt32LE(offset + 8);
    const virtualAddress = buffer.readUInt32LE(offset + 12);
    const rawSize = buffer.readUInt32LE(offset + 16);
    const rawPointer = buffer.readUInt32LE(offset + 20);
    sections.push({
      virtualAddress,
      size: Math.max(virtualSize, rawSize),
      rawPointer,
    });
  }
  const rvaToOffset = (rva) => {
    for (const section of sections) {
      if (
        rva >= section.virtualAddress &&
        rva < section.virtualAddress + section.size
      ) {
        return section.rawPointer + (rva - section.virtualAddress);
      }
    }
    return -1;
  };
  const imports = [];
  let descriptor = rvaToOffset(importRva);
  if (descriptor < 0) return [];
  while (descriptor + 20 <= buffer.length) {
    const nameRva = buffer.readUInt32LE(descriptor + 12);
    if (nameRva === 0) break;
    const nameOffset = rvaToOffset(nameRva);
    if (nameOffset < 0 || nameOffset >= buffer.length) break;
    let end = nameOffset;
    while (end < buffer.length && buffer[end] !== 0) end += 1;
    imports.push(buffer.toString('latin1', nameOffset, end));
    descriptor += 20;
  }
  return [...new Set(imports)];
}

async function copyWindowsRuntimeDependencies(runtimePath, sourceBin, seeds) {
  const available = new Map();
  for (const entry of await readdir(sourceBin)) {
    available.set(entry.toLowerCase(), join(sourceBin, entry));
  }
  const queue = [...seeds];
  const included = new Set(queue.map((path) => basename(path).toLowerCase()));
  const missing = [];
  while (queue.length > 0) {
    const current = queue.pop();
    for (const imported of readPeImports(current)) {
      const key = imported.toLowerCase();
      if (included.has(key)) continue;
      included.add(key);
      if (WINDOWS_SYSTEM_DLL.test(imported.replace(/\.dll$/iu, ''))) continue;
      const source = available.get(key);
      if (source === undefined) {
        missing.push(`${basename(current)} -> ${imported}`);
        continue;
      }
      const target = join(runtimePath, 'bin', basename(source));
      await copyFile(source, target);
      queue.push(target);
    }
  }
  if (missing.length > 0) {
    process.stderr.write(
      `Missing non-system DLL imports:\n  ${missing.join('\n  ')}\n`,
    );
  }
}

async function copyMltData(sourceData, targetData) {
  await mkdir(targetData, { recursive: true });
  const directories = [...MLT_MODULES, 'qt'];
  for (const directory of directories) {
    const source = join(sourceData, directory);
    if (existsSync(source)) {
      await cp(source, join(targetData, directory), { recursive: true });
    }
  }
  for (const file of ['chain_normalizers.ini', 'metaschema.yaml']) {
    const source = join(sourceData, file);
    if (existsSync(source)) await copyFile(source, join(targetData, file));
  }
  for (const file of ['profiles', 'presets']) {
    const source = join(sourceData, file);
    if (existsSync(source)) {
      await cp(source, join(targetData, file), { recursive: true });
    }
  }
}

async function packageWindows() {
  const candidates = [
    process.env.KDENLIVE_ROOT,
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Kdenlive'),
    join(process.env.ProgramFiles ?? 'C:\\Program Files', 'kdenlive'),
    join(
      process.env.LOCALAPPDATA ?? 'C:\\Users\\Public',
      'Programs',
      'Kdenlive',
    ),
  ].filter((candidate) => candidate !== undefined && candidate !== '');
  const sourceRoot =
    argument('--source', undefined) ??
    candidates.find((candidate) =>
      existsSync(join(candidate, 'bin', 'melt.exe')),
    );
  if (sourceRoot === undefined) {
    throw new Error('Kdenlive installation not found; pass --source <dir>');
  }
  const sourceBin = join(sourceRoot, 'bin');
  const sourceModules = join(sourceRoot, 'lib', 'mlt');
  for (const name of ['melt.exe', 'ffmpeg.exe', 'ffprobe.exe']) {
    if (!existsSync(join(sourceBin, name))) {
      throw new Error(`Missing ${join(sourceBin, name)}`);
    }
  }
  await mkdir(join(runtimePathBin(runtimeDir)), { recursive: true });
  await mkdir(join(runtimeDir, 'lib', 'mlt'), { recursive: true });
  const seeds = [];
  for (const name of ['melt.exe', 'ffmpeg.exe', 'ffprobe.exe']) {
    const target = join(runtimeDir, 'bin', name);
    await copyFile(join(sourceBin, name), target);
    seeds.push(target);
  }
  for (const module of MLT_MODULES) {
    const sourceFile = join(sourceModules, `libmlt${module}.dll`);
    if (!existsSync(sourceFile)) {
      throw new Error(`MLT module not found: ${sourceFile}`);
    }
    const target = join(runtimeDir, 'lib', 'mlt', basename(sourceFile));
    await copyFile(sourceFile, target);
    seeds.push(target);
  }
  const plugins = [
    ['platforms', ['qwindows.dll', 'qminimal.dll', 'qoffscreen.dll']],
    ['imageformats', ['qsvg.dll', 'qico.dll', 'qjpeg.dll', 'qgif.dll']],
  ];
  for (const [directory, files] of plugins) {
    for (const file of files) {
      const sourceFile = join(sourceBin, directory, file);
      if (!existsSync(sourceFile)) continue;
      const targetDirectory = join(runtimeDir, 'bin', directory);
      await mkdir(targetDirectory, { recursive: true });
      const target = join(targetDirectory, file);
      await copyFile(sourceFile, target);
      seeds.push(target);
    }
  }
  await copyWindowsRuntimeDependencies(runtimeDir, sourceBin, seeds);
  await copyMltData(
    join(sourceRoot, 'share', 'mlt'),
    join(runtimeDir, 'share', 'mlt'),
  );
  return { source: 'Kdenlive 26.12 package' };
}

function runtimePathBin(directory) {
  return join(directory, 'bin');
}

async function readLdd(path) {
  const result = runCapture('ldd', [path]);
  const libraries = [];
  for (const line of `${result.stdout}\n${result.stderr}`.split(/\r?\n/u)) {
    const match = /^\s*(\S+)\s+=>\s+(\S+)/u.exec(line);
    if (match?.[2] !== undefined && match[2] !== 'not')
      libraries.push(match[2]);
  }
  return libraries;
}

async function lddClosure(seeds) {
  const libraries = new Map();
  for (const seed of seeds) {
    for (const library of await readLdd(seed)) {
      const name = basename(library);
      if (LINUX_SYSTEM_LIBRARY.test(name)) continue;
      libraries.set(name, library);
    }
  }
  return libraries;
}

async function packageLinux() {
  const sourceRoot = '/usr';
  const meltPath = argument('--melt', join(sourceRoot, 'bin', 'melt'));
  const ffmpegPath = argument('--ffmpeg', join(sourceRoot, 'bin', 'ffmpeg'));
  const ffprobePath = argument('--ffprobe', join(sourceRoot, 'bin', 'ffprobe'));
  for (const path of [meltPath, ffmpegPath, ffprobePath]) {
    if (!existsSync(path)) throw new Error(`Missing ${path}`);
  }
  const moduleCandidates = [
    '/usr/lib/x86_64-linux-gnu/mlt-7',
    '/usr/lib/x86_64-linux-gnu/mlt-6',
    '/usr/lib/aarch64-linux-gnu/mlt-7',
  ];
  const sourceModules = moduleCandidates.find((candidate) =>
    existsSync(candidate),
  );
  if (sourceModules === undefined) {
    throw new Error('MLT module directory not found');
  }
  const dataCandidates = ['/usr/share/mlt-7', '/usr/share/mlt-6'];
  const sourceData = dataCandidates.find((candidate) => existsSync(candidate));
  if (sourceData === undefined) throw new Error('MLT data directory not found');
  await mkdir(join(runtimeDir, 'bin'), { recursive: true });
  await mkdir(join(runtimeDir, 'lib', 'mlt'), { recursive: true });
  await mkdir(join(runtimeDir, 'share', 'mlt'), { recursive: true });
  const seeds = [];
  for (const [name, sourcePath] of [
    ['melt', meltPath],
    ['ffmpeg', ffmpegPath],
    ['ffprobe', ffprobePath],
  ]) {
    const target = join(runtimeDir, 'bin', name);
    await copyFile(sourcePath, target);
    await chmod(target, 0o755);
    seeds.push(target);
  }
  const linuxModuleCandidates = {
    core: ['libmltcore.so'],
    avformat: ['libmltavformat.so'],
    qt6: ['libmltqt6.so', 'libmltqt.so'],
    xml: ['libmltxml.so'],
    plus: ['libmltplus.so'],
  };
  for (const module of MLT_MODULES) {
    const sourceFile = linuxModuleCandidates[module]
      .map((name) => join(sourceModules, name))
      .find((candidate) => existsSync(candidate));
    if (sourceFile === undefined) {
      throw new Error(`MLT module not found: ${module}`);
    }
    const target = join(runtimeDir, 'lib', 'mlt', basename(sourceFile));
    await copyFile(sourceFile, target);
    await chmod(target, 0o755);
    seeds.push(target);
  }
  const pluginRoots = [
    '/usr/lib/x86_64-linux-gnu/qt6/plugins',
    '/usr/lib/x86_64-linux-gnu/qt5/plugins',
    '/usr/lib/qt6/plugins',
    '/usr/lib/qt5/plugins',
    '/usr/lib64/qt6/plugins',
    '/usr/lib64/qt5/plugins',
  ];
  const pluginRoot = pluginRoots.find((candidate) => existsSync(candidate));
  if (pluginRoot === undefined)
    throw new Error('Qt6 plugin directory not found');
  const plugins = [
    ['platforms', ['libqoffscreen.so', 'libqminimal.so']],
    ['imageformats', ['libqsvg.so']],
  ];
  for (const [directory, files] of plugins) {
    for (const file of files) {
      const sourceFile = join(pluginRoot, directory, file);
      if (!existsSync(sourceFile)) continue;
      const targetDirectory = join(runtimeDir, 'plugins', directory);
      await mkdir(targetDirectory, { recursive: true });
      const target = join(targetDirectory, file);
      await copyFile(sourceFile, target);
      await chmod(target, 0o755);
      seeds.push(target);
    }
  }
  await copyMltData(sourceData, join(runtimeDir, 'share', 'mlt'));
  await bundleLinuxFonts();
  const librarySeeds = [...seeds];
  const libraries = await lddClosure(librarySeeds);
  for (const [name, sourcePath] of libraries) {
    const target = join(runtimeDir, 'lib', name);
    await copyFile(sourcePath, target);
    await chmod(target, 0o755);
  }
  const libFiles = await listFiles(join(runtimeDir, 'lib'));
  for (const file of libFiles) {
    if (file.includes(`${join('lib', 'mlt')}`)) continue;
    runCapture('patchelf', ['--set-rpath', '$ORIGIN', file]);
  }
  for (const file of await listFiles(join(runtimeDir, 'lib', 'mlt'))) {
    runCapture('patchelf', ['--set-rpath', '$ORIGIN:$ORIGIN/..', file]);
  }
  for (const name of ['melt', 'ffmpeg', 'ffprobe']) {
    runCapture('patchelf', [
      '--set-rpath',
      '$ORIGIN/../lib',
      join(runtimeDir, 'bin', name),
    ]);
  }
  for (const file of await listFiles(join(runtimeDir, 'plugins'))) {
    const depth = file
      .slice(join(runtimeDir, 'plugins').length + 1)
      .split(/[\\/]/u).length;
    const prefix = Array.from({ length: depth }, () => '..').join('/');
    runCapture('patchelf', ['--set-rpath', `$ORIGIN/${prefix}/lib`, file]);
  }
  return { sourceRoot: 'Ubuntu 24.04 distribution packages' };
}

async function bundleLinuxFonts() {
  const fontSources = [
    '/usr/share/fonts/truetype/dejavu',
    '/usr/share/fonts/truetype/liberation',
  ];
  const fontSource = fontSources.find((candidate) => existsSync(candidate));
  if (fontSource === undefined) return;
  await cp(
    fontSource,
    join(runtimeDir, 'share', 'fonts', basename(fontSource)),
    {
      recursive: true,
    },
  );
  const configDirectory = join(runtimeDir, 'etc', 'fonts');
  await mkdir(configDirectory, { recursive: true });
  await writeFile(
    join(configDirectory, 'fonts.conf'),
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <dir prefix="xdg">fonts</dir>
  <cachedir prefix="xdg">fontconfig</cachedir>
</fontconfig>
`,
    'utf8',
  );
}

async function verifyRuntime() {
  if (skipVerify) return;
  const environment = runtimeEnvironment(runtimeDir);
  const melt = executable(runtimeDir, 'melt');
  const ffmpeg = executable(runtimeDir, 'ffmpeg');
  const ffprobe = executable(runtimeDir, 'ffprobe');
  const failures = [];
  const require = (condition, message) => {
    if (!condition) failures.push(message);
  };
  const meltVersion = runCapture(melt, ['-version'], { env: environment });
  require(meltVersion.status ===
    0, `melt -version failed: ${meltVersion.stderr}`);
  for (const [kind, services] of [
    ['producers', ['avformat']],
    ['consumers', ['avformat']],
    ['filters', ['qtext', 'avfilter.subtitles']],
    ['transitions', ['mix', 'qtblend']],
  ]) {
    const query = runCapture(melt, ['-query', kind], { env: environment });
    require(query.status ===
      0, `melt -query ${kind} failed: ${query.stderr.slice(-500)}`);
    for (const service of services) {
      require(query.stdout.includes(
        service,
      ), `MLT ${kind} missing service ${service}`);
    }
  }
  const encoders = runCapture(ffmpeg, ['-hide_banner', '-encoders'], {
    env: environment,
  });
  for (const encoder of ['ffv1', 'pcm_s16le', 'libx264', 'aac']) {
    require(new RegExp(`\\b${encoder}\\b`, 'u').test(
      encoders.stdout,
    ), `FFmpeg encoder missing: ${encoder}`);
  }
  const filters = runCapture(ffmpeg, ['-hide_banner', '-filters'], {
    env: environment,
  });
  for (const filter of [
    'ebur128',
    'volumedetect',
    'blackdetect',
    'freezedetect',
    'showwavespic',
  ]) {
    require(new RegExp(`\\b${filter}\\b`, 'u').test(
      filters.stdout,
    ), `FFmpeg filter missing: ${filter}`);
  }
  const probeVersion = runCapture(ffprobe, ['-version'], {
    env: environment,
  });
  require(probeVersion.status === 0, 'ffprobe -version failed');
  if (failures.length > 0) {
    throw new Error(`Runtime verification failed:\n  ${failures.join('\n  ')}`);
  }
}

async function writeProvenance(sourceInfo, versionInfo) {
  const ffmpegInfo = ffmpegLicenseInfo(versionInfo.buildConfiguration);
  const provenance = {
    schemaVersion: 1,
    name: 'kdenlive-mcp-runtime',
    version: packageJson.version,
    platform: `${platform}-x64`,
    generatedAt: new Date().toISOString(),
    source: sourceInfo,
    executables: {
      melt: {
        path: isWindows ? 'bin/melt.exe' : 'bin/melt',
        version: versionInfo.mltVersion,
        license: 'LGPL-2.1-or-later',
        source: 'https://www.mltframework.org/',
      },
      ffmpeg: {
        path: isWindows ? 'bin/ffmpeg.exe' : 'bin/ffmpeg',
        version: versionInfo.ffmpegVersion,
        license: ffmpegInfo.license,
        source: 'https://ffmpeg.org/',
        buildConfiguration: versionInfo.buildConfiguration,
        nonfreeFlag: ffmpegInfo.nonfree,
      },
      ffprobe: {
        path: isWindows ? 'bin/ffprobe.exe' : 'bin/ffprobe',
        version: versionInfo.ffprobeVersion,
        license: ffmpegInfo.license,
        source: 'https://ffmpeg.org/',
      },
    },
    components: [
      {
        name: 'MLT',
        version: versionInfo.mltVersion,
        license: 'LGPL-2.1-or-later',
        source: 'https://www.mltframework.org/',
      },
      {
        name: 'Qt',
        license: 'LGPL-3.0-only (dynamically linked)',
        source: 'https://www.qt.io/',
        relinkNotice:
          'Qt libraries are dynamically linked and can be replaced with compatible builds to exercise LGPL relinking rights.',
      },
      {
        name: 'FFmpeg',
        version: versionInfo.ffmpegVersion,
        license: ffmpegInfo.license,
        source: 'https://ffmpeg.org/',
        buildConfiguration: versionInfo.buildConfiguration,
      },
    ],
    includedMltModules: MLT_MODULES,
    excluded: [
      'Kdenlive GUI and libraries',
      'QML and QML modules',
      'translations and locales',
      'documentation',
      'unused MLT modules (decklink, frei0r, glaxnimate, ladspa, opencv, openfx, plusgpl, resample, rtaudio, rubberband, sdl2, sox, spatialaudio, vidstab, vorbis, xine)',
      'unused Qt plugins and libraries',
      'frei0r/LADSPA/LV2 plugins',
    ],
    notices: 'THIRD_PARTY_NOTICES.md',
  };
  await writeFile(
    join(runtimeDir, 'PROVENANCE.json'),
    `${JSON.stringify(provenance, null, 2)}\n`,
    'utf8',
  );
  await copyFile(
    join(root, 'THIRD_PARTY_NOTICES.md'),
    join(runtimeDir, 'THIRD_PARTY_NOTICES.md'),
  );
  if (ffmpegInfo.nonfree) {
    process.stderr.write(
      'WARNING: bundled FFmpeg was built with --enable-nonfree; legal review is required before redistribution.\n',
    );
  }
}

async function writeManifest() {
  const files = [];
  for (const path of await listFiles(runtimeDir)) {
    const relativePath = relative(runtimeDir, path).replaceAll('\\', '/');
    if (relativePath === 'MANIFEST.json') continue;
    files.push({
      path: relativePath,
      size: (await stat(path)).size,
      sha256: await hashFile(path),
    });
  }
  await writeFile(
    join(runtimeDir, 'MANIFEST.json'),
    `${JSON.stringify(
      { schemaVersion: 1, name: archiveName, files },
      null,
      2,
    )}\n`,
    'utf8',
  );
}

function collectVersions() {
  const environment = runtimeEnvironment(runtimeDir);
  const meltResult = runCapture(executable(runtimeDir, 'melt'), ['-version'], {
    env: environment,
  });
  const ffmpegResult = runCapture(
    executable(runtimeDir, 'ffmpeg'),
    ['-version'],
    { env: environment },
  );
  const ffprobeResult = runCapture(
    executable(runtimeDir, 'ffprobe'),
    ['-version'],
    { env: environment },
  );
  const buildResult = runCapture(
    executable(runtimeDir, 'ffmpeg'),
    ['-hide_banner', '-buildconf'],
    { env: environment },
  );
  const buildConfiguration = buildResult.stdout || buildResult.stderr;
  return {
    mltVersion: parseVersion(
      `${meltResult.stdout}\n${meltResult.stderr}`,
      'mlt',
    ),
    ffmpegVersion: parseVersion(
      `${ffmpegResult.stdout}\n${ffmpegResult.stderr}`,
      'ffmpeg',
    ),
    ffprobeVersion: parseVersion(
      `${ffprobeResult.stdout}\n${ffprobeResult.stderr}`,
      'ffprobe',
    ),
    buildConfiguration: buildConfiguration
      .split(/\r?\n/u)
      .filter((line) => !/^Exiting with exit code/u.test(line.trim()))
      .join('\n')
      .trim(),
  };
}

async function createArchive() {
  await mkdir(output, { recursive: true });
  const archivePath = join(
    output,
    `${archiveName}.${isWindows ? 'zip' : 'tar.gz'}`,
  );
  await rm(archivePath, { force: true });
  const args = isWindows
    ? ['-a', '-cf', basename(archivePath), '-C', basename(stage), 'runtime']
    : ['-czf', basename(archivePath), '-C', basename(stage), 'runtime'];
  const result = runCapture('tar', args, { cwd: output });
  if (result.status !== 0) {
    throw new Error(`tar failed: ${result.stderr || result.stdout}`);
  }
  const digest = await hashFile(archivePath);
  await writeFile(
    `${archivePath}.sha256`,
    `${digest}  ${basename(archivePath)}\n`,
    'utf8',
  );
  return archivePath;
}

await rm(stage, { recursive: true, force: true });
await mkdir(runtimeDir, { recursive: true });
const sourceInfo = isWindows ? await packageWindows() : await packageLinux();
await verifyRuntime();
const versionInfo = collectVersions();
await writeProvenance(
  {
    ...sourceInfo,
    archive: archiveName,
  },
  versionInfo,
);
await writeManifest();
const rawBytes = await directorySize(runtimeDir);
const archivePath = await createArchive();
const archiveBytes = (await stat(archivePath)).size;
process.stdout.write(
  `${JSON.stringify(
    {
      platform,
      rawBytes,
      rawMiB: Number((rawBytes / 1024 / 1024).toFixed(2)),
      archive: archivePath,
      archiveBytes,
      archiveMiB: Number((archiveBytes / 1024 / 1024).toFixed(2)),
      files: (await listFiles(runtimeDir)).length,
      versions: versionInfo,
    },
    null,
    2,
  )}\n`,
);
