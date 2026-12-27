# Runtime support matrix

| Platform          | Status             | Node | Kdenlive / MLT                      | FFmpeg                      |
| ----------------- | ------------------ | ---- | ----------------------------------- | --------------------------- |
| Windows 10/11 x64 | Supported          | 22+  | Kdenlive 26.04.x–26.12.x, MLT 7.39+ | Kdenlive FFmpeg 8.x         |
| Ubuntu 24.04 x64  | CI tested          | 22+  | Distribution `melt` package         | Distribution FFmpeg package |
| macOS             | Unsupported        | —    | —                                   | —                           |
| ARM               | Not release-tested | —    | —                                   | —                           |

Kdenlive 26.12.0 (MLT 7.43.0) is the current interchange target. It still uses
document format 1.1, the same format as 26.04.x, so projects exported for either
release open in both. Local Windows acceptance evidence was collected on
Kdenlive 26.04.2 / MLT 7.39.0 / FFmpeg 8.0.1.

The machine-readable policy is [runtime-manifest.json](../config/runtime-manifest.json).
`kdenlive-mcp --doctor` is authoritative for one installation: it probes actual
executables, versions, services, filters, transitions, codecs, and encoders.

The first public release uses external runtimes. This avoids silently shipping a
Kdenlive/MLT/FFmpeg build whose module and codec licenses have not been audited as
one distributable bundle. Future self-contained runtime archives require exact
source offers, configure flags, module inventories, notices, and legal review.
