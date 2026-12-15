# AGENTS.md

Persistent instructions for every automated session that works on this repository or that
edits video through its MCP server. These rules are part of the project: apply them before
running your own plan, and update them in the same pull request when the workflow changes.

## 1. Session bootstrap (in this order)

1. Read this file and `docs/local-toolchain.md`.
2. Run `node scripts/toolchain/cli.mjs verify` once per session. It reports the state of
   `melt`, `ffmpeg`, `ffprobe`, `auto-editor`, `FREI0R_PATH`, the effect wrappers and the
   installed skills. Fix nothing silently: report failures and continue with a documented
   fallback.
3. Inspect the project before any edit: `project_get` then `timeline_query`. Mutations
   require `projectId` plus the exact `expectedRevision`; never guess a revision.

## 2. Token economy is a hard requirement

The model must not be used for work the local toolchain can do deterministically. Every
session spends tokens in this order, and stops at the first level that answers the question:

| Level | Where the work happens                                               | Typical cost    |
| ----- | -------------------------------------------------------------------- | --------------- |
| 1     | `ffprobe` / `ffmpeg` / `auto-editor` via `scripts/toolchain`         | no tokens       |
| 2     | Installed Frei0r / MLT plugins invoked by name (no filter authoring) | 1 tool call     |
| 3     | A versioned recipe from `kdenlive://recipes`                         | 1 resource read |
| 4     | Reasoning over JSON deltas produced by levels 1-3                    | model tokens    |

Concretely:

- **Pre-process locally first.** Run `node scripts/toolchain/cli.mjs preprocess <media>` to
  get duration, rational FPS, stream layout, silence spans and keep/drop ranges before
  touching the project. Never ask the model to "listen" to media or to scan clips one by one.
- **Rough-cut locally when the cut is silence-driven.** `preprocess --rough-cut` uses
  `auto-editor` to emit an MLT project (`-ex shotcut`). Import it, verify it, and only then
  refine specific edits through the MCP. Do not reproduce an automatic cut by issuing one
  `timeline_remove_clips` call per gap.
- **Invoke plugins by name.** Prefer an installed Frei0r effect (`frei0r.camerashake`,
  `frei0r.ntsc`, `frei0r.glitch0r`, `frei0r.scanline0r`, ...) over long hand-written
  `clip_set_effects` chains. Parameter slots are positional; read them from
  `melt.exe -query filter=<id>` instead of guessing names.
- **Stay atomic.** Split work into stages (analysis → base cut → effects → audio → captions →
  delivery). Finish and validate one stage before starting the next. Batch array arguments
  instead of issuing many single-clip calls.
- **Never re-read what was already measured.** Reuse the JSON written by the pre-processing
  step; do not re-run `ffprobe` through the model context.

## 3. Validation gates

Close a stage only when its gate passes:

| Stage        | Gate                                                                      |
| ------------ | ------------------------------------------------------------------------- |
| Analysis     | `analysis.json` exists and its `durationSec` matches `timeline_query`     |
| Base cut     | A/V duration delta ≤ 1 frame at the project FPS; no orphaned linked clips |
| Effects      | `timeline_diagnostics_submit` returns no blocking finding                 |
| Render       | `render_submit` → `job_get` polls to success → `job_verify` passes        |
| Delivery     | `ffprobe` of the artifact matches expected duration, FPS, codecs, audio   |
| Project save | `project_checkpoint` taken before risky stages and after acceptance       |

`MELT_EXECUTION_FAILED` blocks the render gate. Report it and stop; do not substitute a
different renderer or present an unverified file as a deliverable.

## 4. Toolchain paths (Windows reference environment)

| Tool          | Path                                                                |
| ------------- | ------------------------------------------------------------------- |
| `melt`        | `C:\Program Files\Kdenlive\bin\melt.exe` (MLT 7.43.0)               |
| `ffmpeg`      | `C:\Program Files\Kdenlive\bin\ffmpeg.exe` (8.1.1)                  |
| `ffprobe`     | `C:\Program Files\Kdenlive\bin\ffprobe.exe` (8.1.1)                 |
| Frei0r        | `C:\Program Files\Kdenlive\lib\frei0r-1` (`FREI0R_PATH`)            |
| Effects XML   | `%APPDATA%\kdenlive\effects` (user scope, no admin needed)          |
| `auto-editor` | Python user Scripts directory (31.12.x)                             |
| Skills        | `.opencode/skills/` (repo) mirrored to `~/.config/opencode/skills/` |

`config/runtime-manifest.json` remains the source of truth for supported runtime versions.
The table above only mirrors the machine that runs the editing sessions.

## 5. Repository hygiene

- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `build:`, `ci:`, `chore:`).
- Back up before overwriting: `project_checkpoint` for Kdenlive projects, `*.bak-<timestamp>`
  for files touched by `scripts/toolchain`.
- Never commit media, renders, `.kdenlive-mcp/` state, SQLite files, tokens or binaries.
- New dependencies need a license/provenance note (see `docs/local-toolchain.md`).
- Before pushing: `pnpm check`, `pnpm docs:check`, plus `pnpm mcp:acceptance` when the MCP
  surface changed and `pnpm capabilities` when runtime discovery changed.
- Do not rewrite history, force-push `main`, or edit generated changelog/release files.

## 6. Where the rest of the workflow lives

| Topic                                       | Document                                      |
| ------------------------------------------- | --------------------------------------------- |
| Toolchain install, verification, revert     | `docs/local-toolchain.md`                     |
| Deterministic routing, recipes, checkpoints | `docs/skills/video-editing-skill.md`          |
| MCP tool contract                           | `docs/mcp-reference.md`                       |
| Runtime support matrix                      | `docs/runtime-support.md`                     |
| In-session skill entry point                | `.opencode/skills/kdenlive-mcp-edit/SKILL.md` |
