# Local editing toolchain

Optional accelerator layer for editing sessions. It never changes the MCP contract, the
runtime manifest or the published packages: everything lives under `scripts/toolchain/`,
`tools/frei0r/` and `.opencode/skills/`, and is installed per machine by one command.

```powershell
node scripts/toolchain/cli.mjs install    # configure env vars, wrappers, skills
node scripts/toolchain/cli.mjs verify     # check every component, exit 1 on failure
```

## What each component is for

| Component          | Source                                             | Role                                                           |
| ------------------ | -------------------------------------------------- | -------------------------------------------------------------- |
| `ffmpeg`/`ffprobe` | bundled with Kdenlive (`bin/ffmpeg.exe`, 8.1.1)    | probe media, detect silence, verify renders                    |
| `melt`             | bundled with Kdenlive (`bin/melt.exe`, MLT 7.43.0) | validate that MLT loads a plugin or a project before rendering |
| `auto-editor`      | PyPI, `auto-editor==31.12.x`                       | silence/audio-driven rough cut, exports MLT (`-ex shotcut`)    |
| `librosa`          | PyPI, `librosa==1.1.x`                             | beat tracking for timeline guides                              |
| Frei0r plugins     | `lib/frei0r-1` inside Kdenlive                     | camera shake, NTSC/VHS, glitch, scanlines, corners             |
| Wrapper XMLs       | `tools/frei0r/xml/`                                | make those plugins appear in the Kdenlive effect list          |
| Skill              | `.opencode/skills/kdenlive-mcp-edit/`              | loads the workflow automatically in new sessions               |

`config/runtime-manifest.json` stays authoritative for what the server supports. This layer
only adds local capability, so a missing component degrades the workflow instead of breaking
the server.

## Installation details

### `FREI0R_PATH`

Set at user scope to `C:\Program Files\Kdenlive\lib\frei0r-1`. Without it, `melt.exe` run
from a terminal resolves no Frei0r plugin (117 filters become 0), which silently changes
what a test render proves. The installer only writes the variable when it is empty, and
`cli.mjs verify` fails loudly when it is missing.

### Effect wrappers

`%APPDATA%\kdenlive\effects` is user-writable, so no elevation is needed. Existing files are
backed up as `<name>.bak-<timestamp>` before being replaced. Install into the application
folder only when you deliberately want machine-wide effects:

```powershell
node scripts/toolchain/cli.mjs install --effects-scope system   # needs an elevated shell
```

Every wrapper is validated first: the installer asks `melt -query filter=<id>` and skips the
file when the plugin is not loadable, so the Kdenlive UI never shows a dead entry.

### Python tools and `PATH`

`auto-editor.exe` is installed into the Python user Scripts directory, which is not on
`PATH` on a default Windows install. The installer appends that directory to the user `PATH`
once (idempotent, duplicate-safe) and records the previous value in
`.kdenlive-mcp/toolchain/path-backup.txt` before touching it.

`librosa` pulls `numba`, `scipy` and `scikit-learn`; expect a few hundred MB in the Python
user site-packages. Skip it with `--skip-python` when only cutting is needed.

### Skills

`.opencode/skills/kdenlive-mcp-edit/` is copied to `~/.config/opencode/skills/` so the
workflow also loads from workspaces outside this repository (editing usually happens in the
media folder, not here). Project-scope skills take precedence when both exist, and both files
are identical by construction.

## Pre-processing media

```powershell
node scripts/toolchain/cli.mjs preprocess "D:\footage\ep01" --out "D:\footage\ep01\.analysis"
node scripts/toolchain/cli.mjs preprocess "D:\footage\ep01\take1.mp4" --rough-cut
node scripts/toolchain/cli.mjs beats "D:\footage\ep01\music.wav" --fps 25 --json markers.json
```

`preprocess` writes one `analysis.json` per input:

```json
{
  "file": "take1.mp4",
  "durationSec": 42.5,
  "fps": { "num": 25, "den": 1 },
  "streams": [
    { "type": "video", "codec": "h264", "width": 1920, "height": 1080 }
  ],
  "silences": [{ "start": 1.2, "end": 2.9, "duration": 1.7 }],
  "keep": [
    { "start": 0, "end": 1.2 },
    { "start": 2.9, "end": 42.5 }
  ]
}
```

Use `keep` for a single batched `timeline_remove_clips`, or `--rough-cut` to let
`auto-editor` produce `roughcut/<name>.mlt` with the cuts already applied. Both paths are
deterministic and cost no model tokens.

`beats` writes Kdenlive-importable guides (`HH:MM:SS.mmm <index>`), and `--json` adds frame
numbers so markers can be pushed straight into `marker_edit` without arithmetic in context.

## Verification

`cli.mjs verify` returns a report with a per-component status and writes the same payload to
`.kdenlive-mcp/toolchain/toolchain-report.json`:

| Check                   | Passes when                                                 |
| ----------------------- | ----------------------------------------------------------- |
| node / pnpm / git       | executable resolves                                         |
| melt / ffmpeg / ffprobe | resolves and reports a version                              |
| `FREI0R_PATH`           | set and points at an existing folder                        |
| Frei0r runtime          | `melt -query filters` lists ≥ 1 `frei0r.*` entry            |
| camera shake            | `frei0r.camerashake` loads and the wrapper XML is installed |
| NTSC / glitch           | `frei0r.ntsc`, `frei0r.glitch0r` load                       |
| auto-editor             | executable runs and reports 31.x                            |
| librosa                 | `python -c "import librosa"` succeeds                       |
| skills                  | repository skill and global mirror both present             |
| MCP server bundle       | `dist/cli.js` exists when the release build is installed    |

## Reverting

```powershell
# 1. Remove the user environment variables
[Environment]::SetEnvironmentVariable('FREI0R_PATH', $null, 'User')

# 2. Remove wrapper XMLs added by this project (system scope needs an elevated shell)
Remove-Item "$env:APPDATA\kdenlive\effects\frei0r_camerashake.xml"

# 3. Remove the Python tools
python -m pip uninstall -y auto-editor librosa

# 4. Remove the global skill mirror
Remove-Item -Recurse "$HOME\.config\opencode\skills\kdenlive-mcp-edit"

# 5. Restore PATH from .kdenlive-mcp/toolchain/path-backup.txt if it was modified
```

## Provenance and licensing

| Component                                                           | License / status                                                                                              |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `auto-editor`                                                       | Unlicense, installed from PyPI, not vendored                                                                  |
| `librosa`                                                           | ISC, installed from PyPI, not vendored                                                                        |
| `frei0r.camerashake`                                                | Bundled with Kdenlive (GPL-compatible MLT/Frei0r distribution), not redistributed                             |
| `PakeMPC` wrapper                                                   | Not redistributed; `tools/frei0r/xml/frei0r_camerashake.xml` is an original file generated from `melt -query` |
| `Vanielsosu`, `gyroflow-frei0r`, `rectalogic/ntsc`                  | Referenced only; no source or binary is copied into this repository                                           |
| `marttasch/Kdenlive-Beat-Detection`, `maxazure/video-editing-skill` | Behaviour re-implemented locally; no upstream code vendored                                                   |

Nothing here is required to build, test or publish the MCP server, and CI does not exercise
it. The layer is intentionally opt-in per machine.
