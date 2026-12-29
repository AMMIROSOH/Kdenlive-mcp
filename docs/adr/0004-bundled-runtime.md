# ADR 0004: bundle the melt, ffmpeg, and ffprobe runtime

- Status: Accepted
- Date: 2026-12-29

## Context

The first public release used external runtimes: users installed Kdenlive
(Windows) or the distribution `melt`/FFmpeg packages (Linux). The Milestone 7
requirement is that a downloaded release works without a separate Kdenlive or
FFmpeg installation. The existing host-install paths still matter for users with
a preferred Kdenlive build and for local acceptance runs.

Bundling changes the licensing and maintenance surface: MLT, Qt, and FFmpeg
binaries and their plugins must be audited, noticed, and tracked per release, and
the runtime must be pruned so the application archive stays small.

## Decision

Ship a separate `runtime/` archive per platform alongside the small application
archive:

- `kdenlive-mcp-runtime-<version>-windows-x64.zip` (genuine ZIP from a pruned
  Kdenlive 26.12.0 / MLT 7.43.0 tree plus pinned FFmpeg-Builds GPL FFmpeg, no
  `--enable-nonfree`)
- `kdenlive-mcp-runtime-<version>-linux-x64.tar.gz` (Ubuntu 24.04 distribution
  MLT 7.22.0 / FFmpeg 6.1.1 tree with `$ORIGIN` rpaths)

The packager (`scripts/bundle-runtime.mjs`) copies only the required executables,
MLT modules, shared `share/mlt` data, required Qt plugins, and the transitive
library closure; it verifies the manifest's MLT services and FFmpeg
encoders/filters before producing the archive.

Discovery order becomes: bundled `runtime/` folder anchored to the installed
application root (never the working directory), then
`MELT_PATH`/`FFMPEG_PATH`/`FFPROBE_PATH`, then `KDENLIVE_ROOT`/`MLT_ROOT`, then
standard install locations, then `PATH`. `KDENLIVE_MCP_RUNTIME=<path>` selects an
explicit bundle and `KDENLIVE_MCP_RUNTIME=host` disables bundled lookup.
`--doctor` reports the source for each executable and passes on a valid bundle.

Release workflows build the runtime archive in the same matrix job as the app
archive, publish matching SHA-256 files, and include the runtime archive in the
existing Sigstore signing and build-provenance attestation steps. The optional
`kdenlive-mcp runtime install` command downloads the pinned runtime asset and
checks its SHA-256 before extraction.

## Licensing boundary

MLT remains LGPL-2.1-or-later and is dynamically loaded as modules. Qt remains
dynamically linked with relink rights; the runtime archive ships Qt notices and
source links. FFmpeg is invoked out of process and rejected if built with
`--enable-nonfree`: Windows uses a pinned FFmpeg-Builds GPL build
(`config/windows-ffmpeg.json`) with `--enable-gpl --enable-version3` and no
nonfree flag, and Linux uses the Ubuntu distribution GPL build. Every bundled
library and package is mapped in `PROVENANCE.json`, `LICENSES.md`, `licenses/`,
and per-archive SBOMs; `THIRD_PARTY_NOTICES.md`, `config/runtime-manifest.json`,
and the root SBOM carry the component inventory.

## Consequences

- Users can run the MCP server from a release archive with no Kdenlive install.
- Release jobs grow in size and time; runtime assets are separate from the app
  archive.
- Runtime archives are large (Windows about 269 MiB raw / 110 MiB ZIP, Linux
  about 272 MiB raw / 111 MiB tar.gz); the Windows ZIP uses real DEFLATE
  compression.
- Host-install discovery and overrides remain intact for users who prefer their
  own Kdenlive or distribution runtime.

## Revisit when

A smaller audited runtime source (for example a reproducible LGPL-only FFmpeg
build), a supported macOS/ARM target, or a legal requirement to change the
shipped FFmpeg/Qt build appears.
