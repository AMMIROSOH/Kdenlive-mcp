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
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

import { createZip } from './zip.mjs';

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
const fileSources = new Map();
const generatedFiles = new Set([
  'PROVENANCE.json',
  'MANIFEST.json',
  'LICENSES.md',
  'sbom.cdx.json',
  'sbom.spdx.json',
  'THIRD_PARTY_NOTICES.md',
]);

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
  /^(?:api-ms-win-.*|ext-ms-win-.*|kernel32|kernelbase|ntdll|user32|gdi32|shell32|shlwapi|ole32|oleaut32|advapi32|ws2_32|winmm|imm32|comdlg32|version|ucrtbase|msvcp\d|vcruntime\d|bcrypt|crypt32|mswsock|netapi32|userenv|uxtheme|dwmapi|dnsapi|iphlpapi|mpr|psapi|secur32|setupapi|winspool|wtsapi32|dbghelp|combase|rpcrt4|shcore|mscms|d3d9|dxgi|d3d11|opengl32|glu32|winhttp|credui|normaliz|wldap32|msimg32|wininet|oleacc|powrprof|propsys|wintrust|ntasn1|ncrypt|winscard|avrt|mfplat|mf|mfuuid|ksuser|strmiids|quartz|vfw32|olepro32|odbc32|odbccp32|wsock32|usp10|gdiplus|msdmo|devenum|cfgmgr32|dxva2|evr|mfreadwrite|dwrite|d2d1|d3d12|comctl32|uxtheme|winconsole|windowscodecs|dbgeng|mscoree|authz|avicap32|bcryptprimitives)$/iu;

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
          DISPLAY: ':0',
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

async function copyWindowsRuntimeDependencies(runtimePath, sourceDirs, seeds) {
  const available = new Map();
  for (const directory of [...sourceDirs].reverse()) {
    for (const entry of await readdir(directory)) {
      available.set(entry.toLowerCase(), join(directory, entry));
    }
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
      fileSources.set(target, source);
      queue.push(target);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing non-system DLL imports:\n  ${missing.join('\n  ')}`,
    );
  }
}

async function copyMltData(sourceData, targetData) {
  for (const required of ['profiles', 'presets']) {
    if (!existsSync(join(sourceData, required))) {
      throw new Error(
        `Required MLT data directory missing: ${join(sourceData, required)}`,
      );
    }
  }
  await mkdir(targetData, { recursive: true });
  const directories = [...MLT_MODULES, 'qt', 'qt6'];
  let copiedModuleData = 0;
  for (const directory of new Set(directories)) {
    const source = join(sourceData, directory);
    if (existsSync(source)) {
      await cp(source, join(targetData, directory), { recursive: true });
      copiedModuleData += 1;
    }
  }
  if (copiedModuleData === 0) {
    throw new Error(`No MLT module data directories found under ${sourceData}`);
  }
  for (const file of ['chain_normalizers.ini', 'metaschema.yaml']) {
    const source = join(sourceData, file);
    if (!existsSync(source)) {
      throw new Error(`Required MLT data file missing: ${source}`);
    }
    await copyFile(source, join(targetData, file));
  }
  for (const file of ['profiles', 'presets']) {
    await cp(join(sourceData, file), join(targetData, file), {
      recursive: true,
    });
  }
}

function detectKdenliveVersion(sourceRoot) {
  const executable = join(sourceRoot, 'bin', 'kdenlive.exe');
  if (!existsSync(executable)) return null;
  const buffer = readFileSync(executable);
  const text = buffer.toString('latin1');
  const matches = [...text.matchAll(/\b(2[0-9]\.\d{2}\.\d+)\b/gu)].map(
    (match) => match[1],
  );
  return matches[0] ?? null;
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
  const ffmpegDir = resolve(
    argument(
      '--ffmpeg-dir',
      process.env.KDENLIVE_MCP_FFMPEG_DIR ??
        join(root, 'artifacts', 'vendor', 'ffmpeg-win64'),
    ),
  );
  const sourceBin = join(sourceRoot, 'bin');
  const sourceModules = join(sourceRoot, 'lib', 'mlt');
  if (!existsSync(join(sourceBin, 'melt.exe'))) {
    throw new Error(`Missing ${join(sourceBin, 'melt.exe')}`);
  }
  for (const name of ['ffmpeg.exe', 'ffprobe.exe']) {
    if (!existsSync(join(ffmpegDir, name))) {
      throw new Error(
        `Redistributable FFmpeg directory is missing ${name}; run pnpm fetch:windows-ffmpeg or pass --ffmpeg-dir`,
      );
    }
  }
  fileSources.set('ffmpeg-dir', ffmpegDir);
  await mkdir(join(runtimeDir, 'bin'), { recursive: true });
  await mkdir(join(runtimeDir, 'lib', 'mlt'), { recursive: true });
  const seeds = [];
  for (const [name, base] of [
    ['melt.exe', sourceBin],
    ['ffmpeg.exe', ffmpegDir],
    ['ffprobe.exe', ffmpegDir],
  ]) {
    const target = join(runtimeDir, 'bin', name);
    await copyFile(join(base, name), target);
    fileSources.set(target, join(base, name));
    seeds.push(target);
  }
  const ffmpegLicense = join(ffmpegDir, 'LICENSE.txt');
  if (existsSync(ffmpegLicense)) {
    await mkdir(join(runtimeDir, 'licenses'), { recursive: true });
    await copyFile(
      ffmpegLicense,
      join(runtimeDir, 'licenses', 'FFmpeg-LICENSE.txt'),
    );
  }
  for (const module of MLT_MODULES) {
    const sourceFile = join(sourceModules, `libmlt${module}.dll`);
    if (!existsSync(sourceFile)) {
      throw new Error(`MLT module not found: ${sourceFile}`);
    }
    const target = join(runtimeDir, 'lib', 'mlt', basename(sourceFile));
    await copyFile(sourceFile, target);
    fileSources.set(target, sourceFile);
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
      fileSources.set(target, sourceFile);
      seeds.push(target);
    }
  }
  await copyWindowsRuntimeDependencies(
    runtimeDir,
    [ffmpegDir, sourceBin],
    seeds,
  );
  await copyMltData(
    join(sourceRoot, 'share', 'mlt'),
    join(runtimeDir, 'share', 'mlt'),
  );
  const kdenliveVersion = detectKdenliveVersion(sourceRoot);
  return {
    source: `${kdenliveVersion === null ? 'Installed Kdenlive package' : `Kdenlive ${kdenliveVersion} package`} + FFmpeg-Builds redistributable shared build`,
    sourceRootLabel: basename(sourceRoot),
  };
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
    fileSources.set(target, sourcePath);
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
    fileSources.set(target, sourceFile);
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
      if (!existsSync(sourceFile)) {
        throw new Error(`Required Qt plugin missing: ${sourceFile}`);
      }
      const targetDirectory = join(runtimeDir, 'plugins', directory);
      await mkdir(targetDirectory, { recursive: true });
      const target = join(targetDirectory, file);
      await copyFile(sourceFile, target);
      await chmod(target, 0o755);
      fileSources.set(target, sourceFile);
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
    fileSources.set(target, sourcePath);
  }
  const runPatchelf = (args) => {
    const result = runCapture('patchelf', args);
    if (result.status !== 0) {
      throw new Error(`patchelf failed: ${result.stderr || result.stdout}`);
    }
  };
  const libFiles = await listFiles(join(runtimeDir, 'lib'));
  for (const file of libFiles) {
    if (file.includes(`${join('lib', 'mlt')}`)) continue;
    runPatchelf(['--set-rpath', '$ORIGIN', file]);
  }
  for (const file of await listFiles(join(runtimeDir, 'lib', 'mlt'))) {
    runPatchelf(['--set-rpath', '$ORIGIN:$ORIGIN/..', file]);
  }
  for (const name of ['melt', 'ffmpeg', 'ffprobe']) {
    runPatchelf([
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
    runPatchelf(['--set-rpath', `$ORIGIN/${prefix}/lib`, file]);
  }
  const osRelease = existsSync('/etc/os-release')
    ? readFileSync('/etc/os-release', 'utf8')
    : '';
  const pretty = /^PRETTY_NAME="?([^"\n]+)"?/mu.exec(osRelease)?.[1];
  return { source: pretty ?? 'Linux distribution packages' };
}

async function bundleLinuxFonts() {
  const fontSources = [
    '/usr/share/fonts/truetype/dejavu',
    '/usr/share/fonts/truetype/liberation',
  ];
  const fontSource = fontSources.find((candidate) => existsSync(candidate));
  if (fontSource === undefined) {
    throw new Error('No bundled font source found (install fonts-dejavu-core)');
  }
  const targetFonts = join(runtimeDir, 'share', 'fonts', basename(fontSource));
  await cp(fontSource, targetFonts, { recursive: true });
  for (const file of await listFiles(targetFonts)) {
    const relativePath = relative(targetFonts, file);
    fileSources.set(file, join(fontSource, relativePath));
  }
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
  if (platform === 'linux') {
    const noLibraryPath = { ...environment };
    delete noLibraryPath.LD_LIBRARY_PATH;
    const rpathMelt = runCapture(melt, ['-version'], { env: noLibraryPath });
    const rpathFfmpeg = runCapture(ffmpeg, ['-version'], {
      env: noLibraryPath,
    });
    require(rpathMelt.status ===
      0, `melt does not run without LD_LIBRARY_PATH (rpath missing): ${rpathMelt.stderr}`);
    require(rpathFfmpeg.status ===
      0, `ffmpeg does not run without LD_LIBRARY_PATH (rpath missing): ${rpathFfmpeg.stderr}`);
  }
  if (failures.length > 0) {
    throw new Error(`Runtime verification failed:\n  ${failures.join('\n  ')}`);
  }
}

function linuxPackageInfo(sourcePath) {
  const canonical = existsSync(sourcePath)
    ? realpathSync(sourcePath)
    : sourcePath;
  let owner = runCapture('dpkg-query', ['-S', canonical]);
  if (owner.status !== 0) owner = runCapture('dpkg-query', ['-S', sourcePath]);
  if (owner.status !== 0) return null;
  const line = owner.stdout.trim().split(/\r?\n/u)[0] ?? '';
  const match = /^([^:\s]+)(?::[^\s:]+)?: /u.exec(line);
  if (match?.[1] === undefined) return null;
  const packageName = match[1];
  const version = runCapture('dpkg-query', [
    '-W',
    '-f=${Version}',
    packageName,
  ]).stdout.trim();
  return { packageName, version };
}

function copyLinuxCopyrights(components) {
  const licenseDirectory = join(runtimeDir, 'licenses');
  for (const component of components) {
    if (!component.packageName) continue;
    const packageName = component.packageName;
    const candidates = [
      join('/usr/share/doc', packageName, 'copyright'),
      join('/usr/share/doc', packageName, 'copyright.gz'),
    ];
    const source = candidates.find((candidate) => existsSync(candidate));
    if (source === undefined) {
      component.license = `See ${join(component.source, 'copyright')}`;
      continue;
    }
    let contents;
    if (source.endsWith('.gz')) {
      contents = gunzipSync(readFileSync(source)).toString('utf8');
    } else {
      contents = readFileSync(source, 'utf8');
    }
    const file = `licenses/${packageName}.txt`;
    component.licenseFile = file;
    component.license = `See ${file}`;
    mkdirSync(licenseDirectory, { recursive: true });
    writeFileSync(join(licenseDirectory, `${packageName}.txt`), contents);
  }
}

async function collectComponents(versionInfo) {
  const ffmpegInfo = ffmpegLicenseInfo(versionInfo.buildConfiguration);
  const componentsByKey = new Map();
  const add = (component, file) => {
    const key = `${component.name}|${component.version}|${component.license}|${component.source}`;
    let entry = componentsByKey.get(key);
    if (entry === undefined) {
      entry = { ...component, files: [] };
      componentsByKey.set(key, entry);
    }
    entry.files.push(file);
  };
  const rules =
    platform === 'windows'
      ? JSON.parse(
          readFileSync(
            join(root, 'config', 'runtime-library-licenses.json'),
            'utf8',
          ),
        ).windows
      : [];
  const windowsMatch = (relativePath) => {
    if (relativePath.startsWith('share/mlt/'))
      return {
        name: 'MLT',
        version: versionInfo.mltVersion,
        license: 'LGPL-2.1-or-later',
        source: 'https://www.mltframework.org/',
      };
    if (
      relativePath.includes('/platforms/') ||
      relativePath.includes('/imageformats/')
    ) {
      return {
        name: 'Qt 6',
        license: 'LGPL-3.0-only',
        source: 'https://www.qt.io/',
      };
    }
    const base = basename(relativePath);
    for (const rule of rules) {
      if (!new RegExp(rule.match, 'iu').test(base)) continue;
      return {
        name: rule.name,
        version:
          rule.name === 'MLT'
            ? versionInfo.mltVersion
            : rule.name === 'FFmpeg'
              ? versionInfo.ffmpegVersion
              : undefined,
        license:
          rule.license === '@FFMPEG@' ? ffmpegInfo.license : rule.license,
        source: rule.source,
      };
    }
    throw new Error(`Unmapped bundled runtime file: ${relativePath}`);
  };
  const dataPackageVersion =
    platform === 'linux'
      ? runCapture('dpkg-query', [
          '-W',
          '-f=${Version}',
          'libmlt-data',
        ]).stdout.trim()
      : '';
  for (const path of await listFiles(runtimeDir)) {
    const relativePath = relative(runtimeDir, path).replaceAll('\\', '/');
    if (generatedFiles.has(relativePath)) continue;
    if (relativePath.startsWith('licenses/')) continue;
    if (platform === 'windows') {
      add(windowsMatch(relativePath), relativePath);
      continue;
    }
    if (relativePath.startsWith('etc/')) continue;
    if (relativePath.startsWith('share/mlt/')) {
      add(
        {
          name: 'libmlt-data',
          version: dataPackageVersion || versionInfo.mltVersion,
          license: 'LGPL-2.1-or-later',
          source: 'https://www.mltframework.org/',
        },
        relativePath,
      );
      continue;
    }
    const sourcePath = fileSources.get(path);
    if (sourcePath === undefined) {
      throw new Error(`No source mapping for bundled file: ${relativePath}`);
    }
    const info = linuxPackageInfo(sourcePath);
    if (info === null) {
      throw new Error(
        `Could not determine package for bundled file: ${relativePath} (${sourcePath})`,
      );
    }
    add(
      {
        name: info.packageName,
        packageName: info.packageName,
        version: info.version,
        license: 'see license file',
        source: `https://packages.ubuntu.com/noble/${info.packageName}`,
      },
      relativePath,
    );
  }
  const components = [...componentsByKey.values()].sort((left, right) =>
    left.name.localeCompare(right.name),
  );
  if (platform === 'linux') copyLinuxCopyrights(components);
  return components;
}

async function writeComponents(components, versionInfo) {
  const ffmpegInfo = ffmpegLicenseInfo(versionInfo.buildConfiguration);
  await writeFile(
    join(runtimeDir, 'LICENSES.md'),
    `# Bundled runtime components\n\nThis file inventories every bundled file by upstream component, version, license, and source. Full license texts (when available) are in \`licenses/\`.\n\n| Component | Version | License | Source | Files |\n| --- | --- | --- | --- | --- |\n${components
      .map(
        (component) =>
          `| ${component.name} | ${component.version ?? 'bundled'} | ${component.license} | ${component.source} | ${String(component.files.length)} |`,
      )
      .join('\n')}\n`,
    'utf8',
  );
  const cdxComponents = components.map((component) => {
    const version = component.version ?? 'bundled';
    const purl = `pkg:generic/${encodeURIComponent(component.name)}@${encodeURIComponent(version)}`;
    return {
      type: 'library',
      'bom-ref': purl,
      name: component.name,
      version,
      purl,
      licenses: [{ license: { name: component.license } }],
      properties: [
        { name: 'kdenlive-mcp:source', value: component.source },
        { name: 'kdenlive-mcp:files', value: component.files.join(', ') },
      ],
    };
  });
  const timestamp = new Date().toISOString();
  await writeFile(
    join(runtimeDir, 'sbom.cdx.json'),
    `${JSON.stringify(
      {
        bomFormat: 'CycloneDX',
        specVersion: '1.5',
        version: 1,
        metadata: {
          timestamp,
          component: {
            type: 'application',
            name: 'kdenlive-mcp-runtime',
            version: packageJson.version,
          },
        },
        components: cdxComponents,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  const spdxToken = /^[A-Za-z0-9][A-Za-z0-9.+-]*$/u;
  const spdxLicense = (license) => {
    if (license === 'NOASSERTION' || license === 'NONE') return license;
    if (license.startsWith('See ')) return 'NOASSERTION';
    const tokens = license.split(' ');
    if (tokens.length === 0 || !spdxToken.test(tokens[0] ?? '')) {
      return 'NOASSERTION';
    }
    let index = 1;
    while (index < tokens.length) {
      const token = tokens[index];
      if (token === 'WITH') {
        return index + 2 === tokens.length &&
          spdxToken.test(tokens[index + 1] ?? '')
          ? license
          : 'NOASSERTION';
      }
      if (token !== 'AND' && token !== 'OR') return 'NOASSERTION';
      if (!spdxToken.test(tokens[index + 1] ?? '')) return 'NOASSERTION';
      index += 2;
    }
    return license;
  };
  const spdxPackages = cdxComponents.map((component, index) => {
    const license = spdxLicense(component.licenses[0].license.name);
    return {
      SPDXID: `SPDXRef-Package-${String(index + 1)}`,
      name: component.name,
      versionInfo: component.version,
      downloadLocation: component.properties?.[0]?.value ?? 'NOASSERTION',
      filesAnalyzed: false,
      licenseConcluded: license,
      licenseDeclared: license,
      externalRefs: [
        {
          referenceCategory: 'PACKAGE-MANAGER',
          referenceType: 'purl',
          referenceLocator: component.purl,
        },
      ],
    };
  });
  const namespaceHash = createHash('sha256')
    .update(`${packageJson.version}-${platform}-${timestamp}`)
    .digest('hex');
  await writeFile(
    join(runtimeDir, 'sbom.spdx.json'),
    `${JSON.stringify(
      {
        spdxVersion: 'SPDX-2.3',
        dataLicense: 'CC0-1.0',
        SPDXID: 'SPDXRef-DOCUMENT',
        name: `kdenlive-mcp-runtime-${packageJson.version}-${platform}-x64`,
        documentNamespace: `https://github.com/AMMIROSOH/Kdenlive-mcp/sbom/runtime/${namespaceHash}`,
        creationInfo: {
          created: timestamp,
          creators: ['Tool: scripts/bundle-runtime.mjs'],
        },
        packages: spdxPackages,
        relationships: spdxPackages.map((item) => ({
          spdxElementId: 'SPDXRef-DOCUMENT',
          relationshipType: 'DESCRIBES',
          relatedSpdxElement: item.SPDXID,
        })),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return ffmpegInfo;
}

async function writeProvenance(sourceInfo, versionInfo, components) {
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
    components,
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
    licenses: 'LICENSES.md',
    sbom: ['sbom.cdx.json', 'sbom.spdx.json'],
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
  const result = {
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
  if (ffmpegLicenseInfo(result.buildConfiguration).nonfree) {
    throw new Error(
      'Refusing to bundle FFmpeg built with --enable-nonfree (not redistributable)',
    );
  }
  return result;
}

async function createArchive() {
  await mkdir(output, { recursive: true });
  const archivePath = join(
    output,
    `${archiveName}.${isWindows ? 'zip' : 'tar.gz'}`,
  );
  await rm(archivePath, { force: true });
  if (isWindows) {
    const entries = [];
    for (const file of await listFiles(runtimeDir)) {
      const relativePath = relative(runtimeDir, file).replaceAll('\\', '/');
      entries.push({
        path: `runtime/${relativePath}`,
        data: await readFile(file),
        mode: relativePath.startsWith('bin/') ? 0o755 : 0o644,
      });
    }
    await writeFile(archivePath, createZip(entries));
    const magic = (await readFile(archivePath)).subarray(0, 4).toString('hex');
    if (magic !== '504b0304') {
      throw new Error(`Windows archive is not a ZIP file (magic ${magic})`);
    }
  } else {
    const result = runCapture(
      'tar',
      ['-czf', basename(archivePath), '-C', basename(stage), 'runtime'],
      { cwd: output },
    );
    if (result.status !== 0) {
      throw new Error(`tar failed: ${result.stderr || result.stdout}`);
    }
    const magic = (await readFile(archivePath)).subarray(0, 2).toString('hex');
    if (magic !== '1f8b') {
      throw new Error(`Linux archive is not a gzip file (magic ${magic})`);
    }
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
const components = await collectComponents(versionInfo);
await writeComponents(components, versionInfo);
await writeProvenance(
  {
    ...sourceInfo,
    archive: archiveName,
  },
  versionInfo,
  components,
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
