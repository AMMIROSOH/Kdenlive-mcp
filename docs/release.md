# Release process

1. Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm docs:check`,
   `pnpm render:acceptance`, and `pnpm mcp:acceptance` on a supported runtime.
2. Run `pnpm sbom` and inspect both CycloneDX and SPDX documents.
3. Build both platform archives with `pnpm package:release -- --platform <platform>` and build the separate runtime archives with `pnpm bundle:runtime -- --platform <platform>`.
4. Compare each extracted `MANIFEST.json` with a clean rebuild and verify archive checksums.
5. Review dependency licenses, runtime manifest, notices, CodeQL, dependency review,
   and secret scanning. Runtime binaries are published in the separate
   `kdenlive-mcp-runtime-<version>-<platform>-x64` archive with its own SHA-256,
   Sigstore bundle, and build-provenance attestation. Review the bundled FFmpeg
   flags recorded in `PROVENANCE.json` (the Kdenlive Windows build currently
   reports `--enable-nonfree` and requires legal sign-off before release).
6. Merge a conventional commit carrying `[release]` to let Release Please create
   the release PR/release.
7. The published-release workflow rebuilds app and runtime archives, creates
   SBOMs/checksums, keylessly signs blobs with Sigstore, and uploads all assets.
   It also runs the bundled-runtime acceptance test on both platforms and in a
   bare Node-only Linux container.
8. Verify the GitHub attestations/signature bundles and test installation from the
   uploaded archives before announcing the release.

Release automation supports signing, but maintainer review is still required.
Never describe an artifact as independently audited or reproducible across archive
formats unless the clean-build comparison has actually been completed.

Release Please marker: merge a PR whose title or body contains `[release]` to open the next version PR.
