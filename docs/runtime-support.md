# Runtime support matrix

| Platform          | Status             | Node | Bundled runtime          | Host fallback                |
| ----------------- | ------------------ | ---- | ------------------------ | ---------------------------- |
| Windows 10/11 x64 | Supported          | 22+  | MLT 7.43.0, FFmpeg 9.1   | Kdenlive 26.04.x–26.12.x     |
| Ubuntu 24.04 x64  | Bundled-tested     | 22+  | MLT 7.22.0, FFmpeg 6.1.1 | Distribution `melt` / FFmpeg |
| macOS             | Unsupported        | —    | —                        | —                            |
| ARM               | Not release-tested | —    | —                        | —                            |

Linux runtime archives are built on Ubuntu 24.04 and require glibc 2.38 or
newer (Ubuntu 24.04+; not Ubuntu 22.04/glibc 2.35 or Debian 12/glibc 2.36).
`kdenlive-mcp runtime install` runs `melt -version` before swapping the runtime
folder and fails if the runtime cannot start on the host.

Kdenlive 26.12.0 (MLT 7.43.0) is the current interchange target. It still uses
document format 1.1, the same format as 26.04.x, so projects exported for either
release open in both. Local Windows acceptance evidence was collected on
Kdenlive 26.04.2 / MLT 7.39.0 / FFmpeg 8.0.1 and on the bundled Kdenlive 26.12
runtime.

The machine-readable policy is [runtime-manifest.json](../config/runtime-manifest.json).
`kdenlive-mcp --doctor` is authoritative for one installation: it probes actual
executables, versions, services, filters, transitions, codecs, encoders, and
reports whether the runtime came from the bundle, environment overrides, a
Kdenlive/MLT root, a standard installation directory, or `PATH`.

## Bundled runtime

Public releases publish self-contained runtime archives separately from the
small application archive:

- `kdenlive-mcp-runtime-<version>-windows-x64.zip`
- `kdenlive-mcp-runtime-<version>-linux-x64.tar.gz`

Extract the runtime archive into the application directory so that a `runtime/`
folder sits beside `app/` (or beside the launcher). Each archive contains only
the `runtime/` tree, checksum files accompany the archives, and release workflows
sign and attest them with Sigstore and GitHub build provenance. The
`kdenlive-mcp runtime install` command downloads the pinned runtime asset for the
app version and verifies its published SHA-256 before extracting it.

### Discovery order

1. Bundled `runtime/` folder anchored to the installed application root (not the
   current working directory). `KDENLIVE_MCP_RUNTIME=<path>` selects an explicit
   bundle; `KDENLIVE_MCP_RUNTIME=host` disables bundled lookup.
2. `MELT_PATH`, `FFMPEG_PATH`, and `FFPROBE_PATH` as an executable file or a
   containing directory.
3. `KDENLIVE_ROOT` and `MLT_ROOT`.
4. Standard Windows system and per-user Kdenlive directories.
5. Linux `/usr`, `/usr/local`, `/opt/kdenlive`, and AppImage `APPDIR`.
6. `PATH`.

The bundled runtime wins when present. Existing host-install environment
overrides keep working whenever the bundle is absent. Windows Melt runs remain
environment-sanitized so host Qt/MLT variables cannot poison the bundled modules;
for bundled runtimes the sanitized environment is rebuilt from the runtime's own
`lib/mlt` and `share/mlt` paths.

### What is included

- Windows x64: `melt.exe`, `ffmpeg.exe`, `ffprobe.exe`, the core, avformat, qt6,
  xml, and plus MLT modules, `share/mlt` profiles/presets/module data, the Qt6
  libraries and only the platform/image-format plugins required by those modules,
  and the transitive PE import closure of those files. Kdenlive GUI, QML,
  translations, documentation, unused MLT modules, unused Qt plugins, and
  frei0r/LADSPA/LV2 plugins are excluded.
- Linux x64: distribution `melt`, `ffmpeg`, and `ffprobe` with the equivalent
  MLT modules and `share/mlt` data, the `ldd` closure for those binaries and the
  offscreen/minimal/minimal-style Qt plugins, patched with `$ORIGIN` rpaths so
  the tree is relocatable. A DejaVu font and a minimal Fontconfig file are
  included so text rendering works on bare images.

Measured sizes on 2026-12-29:

| Platform | Raw `runtime/` | Archive     | Notes                                          |
| -------- | -------------- | ----------- | ---------------------------------------------- |
| Windows  | ~269.36 MiB    | ~109.83 MiB | 371 files + license texts, genuine DEFLATE ZIP |
| Linux    | ~272.24 MiB    | ~110.72 MiB | 745 files incl. 206 license texts, tar.gz      |

Windows uses a genuine DEFLATE ZIP (the earlier `.zip` was an uncompressed tar);
the Windows archive compresses the large FFmpeg/Qt DLL payload to ~110 MiB from
the ~665 MiB Kdenlive installation (whose `bin/` alone is ~600 MiB).

### Provenance and licensing

Each runtime archive carries `runtime/PROVENANCE.json` (every bundled file mapped
to component, version, license, and source), `runtime/LICENSES.md`, `licenses/`
texts (Ubuntu copyright files on Linux, FFmpeg license on Windows),
`runtime/MANIFEST.json`, per-archive `sbom.cdx.json`/`sbom.spdx.json` (generated
from the actual files at bundle time), and
`runtime/THIRD_PARTY_NOTICES.md` with exact versions, configure flags, and
source links. Packaging fails hard if FFmpeg reports `--enable-nonfree`. Windows
uses the pinned FFmpeg-Builds GPL shared build in `config/windows-ffmpeg.json`
(`pnpm fetch:windows-ffmpeg`); Linux uses the Ubuntu 24.04 distribution
FFmpeg 6.1.1 build. MLT is LGPL-2.1-or-later and dynamically loaded; Qt is
dynamically linked so relinking with compatible Qt builds remains possible. See
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) and [ADR 0004](adr/0004-bundled-runtime.md).

### Verification status

- The generated `.zip` and `.tar.gz` archives are extracted from scratch by the
  test harness (with manifest verification) and tested in a bare
  `node:22-trixie-slim` Docker image (Node only, no Kdenlive or system FFmpeg),
  passing `--doctor`, export rendering, media ingest, frame/range/audio/waveform/
  contact-sheet previews, MCP acceptance, and verification.
- The installer is unit-tested against a local HTTP server for asset naming,
  checksum mismatch preservation, atomic overwrite, architecture rejection, and
  ZIP path-traversal rejection.
- Windows end-to-end acceptance ran against the pruned bundle with `PATH` and
  Kdenlive environment variables cleared; `--doctor` reported
  `source: bundled`.
- Host-install runtime tests and render/MCP acceptance continue to pass unchanged
  when no bundle is present.
