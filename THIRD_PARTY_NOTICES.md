# Third-party notices

Release archives for kdenlive-mcp now ship an optional, separately published
runtime archive containing `melt`, `ffmpeg`, and `ffprobe` plus the libraries and
plugins they load. The application archive itself contains only the Node
application and its locked npm dependencies. Package lockfiles, generated
production-license inventories, release SBOMs, and each runtime archive's
`PROVENANCE.json` and `MANIFEST.json` are authoritative for the exact shipped
bits and their checksums.

| Component            | Intended use                           | License in the bundled runtime                                      | Distribution action                                                               |
| -------------------- | -------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| MLT / `melt`         | Out-of-process rendering               | LGPL-2.1-or-later; dynamically loaded modules                       | Ship notices, source offer, module inventory, and replacement/relink rights       |
| FFmpeg / `ffprobe`   | Out-of-process inspection and encoding | GPL-3.0-or-later on the Kdenlive Windows build; GPL build on Ubuntu | Record configure flags/codecs; comply with the build license; see nonfree warning |
| Qt libraries/plugins | Required by MLT Qt/avformat modules    | LGPL-3.0-only (Windows Qt6, Linux Qt5), dynamically linked          | Ship notices and preserve relinking/replacement rights                            |
| Kdenlive             | Optional external review editor        | GPL-3.0-or-later                                                    | Not bundled beyond shared MLT runtime pieces; link users upstream                 |
| Node.js              | Application runtime                    | MIT                                                                 | Not bundled; install Node.js 22+ separately                                       |
| Node.js packages     | Application/build dependencies         | Per lockfile                                                        | Generate license report and SBOM for every release                                |
| MCP TypeScript SDK   | MCP protocol transports and schemas    | MIT                                                                 | Retain license notice and pin the tested protocol version                         |
| Python packages      | Analysis worker dependencies           | Per lockfile                                                        | Generate license report and SBOM for every release                                |

## Bundled runtime provenance

- Runtime archives are published as
  `kdenlive-mcp-runtime-<version>-windows-x64.zip` and
  `kdenlive-mcp-runtime-<version>-linux-x64.tar.gz` with accompanying `.sha256`
  files, Sigstore bundles, and GitHub build-provenance attestations.
- Windows x64: `melt`/MLT 7.43.0, FFmpeg 9.1, and Qt 6 libraries selected from the
  Kdenlive 26.12 package. Included MLT modules: `core`, `avformat`, `qt6`, `xml`,
  `plus`. The Kdenlive FFmpeg build reports
  `--enable-gpl --enable-version3 --enable-nonfree`; the `--enable-nonfree` flag
  requires legal review before redistribution and is recorded in
  `runtime/PROVENANCE.json` with a packaging warning.
- Linux x64: `melt`/MLT 7.22.0, FFmpeg 6.1.1, and Qt 5 libraries from the Ubuntu
  24.04 distribution packages. Included MLT modules: `core`, `avformat`, `qt`,
  `xml`, `plus`.
- MLT source: <https://www.mltframework.org/>. FFmpeg source:
  <https://ffmpeg.org/>. Qt source and relinking information:
  <https://www.qt.io/>. Corresponding-source and license copies for the exact
  distribution packages are available from those upstream projects and
  distribution archive mirrors; the shipped `PROVENANCE.json` records the exact
  versions and configure flags.
- Qt and MLT libraries are dynamically linked/loaded. Users may replace the
  bundled dynamic libraries with compatible builds to exercise LGPL relinking
  rights; the application does not link them statically.
- Each runtime archive contains `runtime/THIRD_PARTY_NOTICES.md`,
  `runtime/PROVENANCE.json`, and a file-hash `runtime/MANIFEST.json`.

`pnpm licenses:report` generates the exact locked production package inventory.
SBOM generation (`pnpm sbom`) includes the bundled runtime components from
`config/runtime-manifest.json`. Before bundling any new external runtime, complete
the checklist in ADR 0001 and update this file, the manifest, and the runtime
provenance output for the exact shipped binaries.
