# Third-party notices

Release archives for kdenlive-mcp ship an optional, separately published runtime
archive containing `melt`, `ffmpeg`, and `ffprobe` plus every library, plugin, and
data file they load. The application archive contains only the Node application
and its locked npm dependencies. Package lockfiles, generated production-license
inventories, release SBOMs, and each runtime archive's `PROVENANCE.json`,
`LICENSES.md`, `licenses/` texts, `MANIFEST.json`, `sbom.cdx.json`, and
`sbom.spdx.json` are authoritative for the exact shipped bits.

| Component            | Intended use                           | License in the bundled runtime                                                         | Distribution action                                                                 |
| -------------------- | -------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| MLT / `melt`         | Out-of-process rendering               | LGPL-2.1-or-later; dynamically loaded modules                                          | Ship notices, source offers, module inventory, and replacement/relink rights        |
| FFmpeg / `ffprobe`   | Out-of-process inspection and encoding | GPL-3.0-or-later on Windows (FFmpeg-Builds, no nonfree); GPL-2.0 build on Ubuntu 24.04 | Record configure flags/codecs; reject `--enable-nonfree`; comply with build license |
| Qt libraries/plugins | Required by MLT Qt/avformat modules    | LGPL-3.0-only (Windows Qt6, Linux Qt5), dynamically linked                             | Ship notices and preserve relinking/replacement rights                              |
| Kdenlive             | Optional external review editor        | GPL-3.0-or-later                                                                       | Not bundled beyond shared MLT runtime pieces; link users upstream                   |
| Node.js              | Application runtime                    | MIT                                                                                    | Not bundled; install Node.js 22+ separately                                         |
| Node.js packages     | Application/build dependencies         | Per lockfile                                                                           | Generate license report and SBOM for every release                                  |
| MCP TypeScript SDK   | MCP protocol transports and schemas    | MIT                                                                                    | Retain license notice and pin the tested protocol version                           |
| Python packages      | Analysis worker dependencies           | Per lockfile                                                                           | Generate license report and SBOM for every release                                  |

## Bundled runtime provenance

- Runtime archives are published as
  `kdenlive-mcp-runtime-<version>-windows-x64.zip` (genuine DEFLATE ZIP) and
  `kdenlive-mcp-runtime-<version>-linux-x64.tar.gz` with accompanying `.sha256`
  files, Sigstore bundles, and GitHub build-provenance attestations.
- Windows x64: `melt`/MLT 7.43.0 and Qt 6 from the Kdenlive 26.12.0 package, plus
  the pinned FFmpeg-Builds shared GPL build `n9.1-68-g08fe207199`
  (`config/windows-ffmpeg.json`). The packaging script rejects any FFmpeg build
  configured with `--enable-nonfree`. Included MLT modules: `core`, `avformat`,
  `qt6`, `xml`, `plus`.
- Linux x64: `melt`/MLT 7.22.0, FFmpeg 6.1.1, and Qt 5 from Ubuntu 24.04
  distribution packages. Included MLT modules: `core`, `avformat`, `qt`,
  `xml`, `plus`.
- Every bundled file is mapped to an upstream component in `PROVENANCE.json` and
  the archive SBOMs. Linux archives include each owning Debian/Ubuntu package's
  copyright text under `licenses/`; Windows archives include the FFmpeg license
  text and the `LICENSES.md` inventory with SPDX identifiers and source links.
- MLT source: <https://www.mltframework.org/>. FFmpeg source:
  <https://ffmpeg.org/> and <https://github.com/FFmpeg-Builds/FFmpeg-Builds>.
  Qt source and relinking information: <https://www.qt.io/>. Corresponding
  sources for the exact versions are available from those upstream projects and
  distribution archive mirrors; `PROVENANCE.json` records exact versions and
  configure flags.
- Qt and MLT libraries are dynamically linked/loaded. Users may replace the
  bundled dynamic libraries with compatible builds to exercise LGPL relinking
  rights; the application does not link them statically.
- `kdenlive-mcp runtime install` verifies the published SHA-256 before
  extraction; passing `--verify-sigstore` additionally runs `cosign verify-blob`
  against the release bundle with the expected GitHub Actions identity/issuer.
  The default checksum-only mode detects transport corruption but does not
  independently prove the publisher identity.

`pnpm licenses:report` generates the exact locked production package inventory.
SBOM generation (`pnpm sbom`) includes the bundled runtime libraries and
packages from `config/runtime-library-licenses.json`,
`config/linux-runtime-packages.json`, and per-archive SBOMs generated by
`scripts/bundle-runtime.mjs`. Before bundling any new external runtime, complete
the checklist in ADR 0001 and update this file, the manifest, and the runtime
provenance output for the exact shipped binaries.
