---
name: Kdenlive MCP editing workflow
description: Use when editing video with the Kdenlive MCP server in this project - pre-process media locally, route the request to a versioned recipe, apply atomic revision-guarded edits, and validate renders. Covers tone/token-saving rules, Frei0r plugin usage, auto-editor rough cuts and beat guides.
---

# Kdenlive MCP editing workflow

This skill is the in-session entry point. The authoritative rules live in `AGENTS.md` at the
repository root, with details in `docs/local-toolchain.md` and
`docs/skills/video-editing-skill.md`. Read them when a task goes beyond the steps below.

## Every session

1. `node scripts/toolchain/cli.mjs verify` — establishes the real state of `melt`, `ffmpeg`,
   `ffprobe`, `auto-editor`, `FREI0R_PATH`, effect wrappers and skills. Report failures,
   never work around them silently.
2. `project_get` then `timeline_query` — never edit from assumption. Mutations need the exact
   `expectedRevision`.
3. Pick one row of the routing table in `docs/skills/video-editing-skill.md` and read that
   recipe from `kdenlive://recipes/<id>` instead of inventing steps.

## Token discipline

- Measure locally, not in the model: `preprocess` returns duration, rational FPS, streams,
  silence spans and keep ranges in one JSON file. Reuse it.
- Let `preprocess --rough-cut` produce the `auto-editor` MLT for silence-driven cuts. Do not
  issue one removal call per gap.
- Call installed Frei0r effects by identifier (`frei0r.camerashake`, `frei0r.ntsc`,
  `frei0r.glitch0r`, `frei0r.scanline0r`). Slot parameters are positional; consult
  `melt -query filter=<id>` rather than guessing.
- Batch arrays, one stage at a time, validate before the next stage.

## Validation

`timeline_diagnostics_submit` after structural edits, `preview_submit` before any export,
`job_verify` before calling a render done. `MELT_EXECUTION_FAILED` blocks delivery: report
and stop, never ship an unverified file.

## Useful commands

```powershell
node scripts/toolchain/cli.mjs verify
node scripts/toolchain/cli.mjs preprocess <path> --out <dir> [--rough-cut] [--beats]
node scripts/toolchain/cli.mjs beats <audio> --fps 25 --json markers.json
node scripts/toolchain/cli.mjs install [--effects-scope system] [--skip-python]
```
