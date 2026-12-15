# Deterministic editing skill

This document adapts the workflow of `maxazure/video-editing-skill` (route an intent to a
plan, checkpoint, execute, verify) to the primitives this repository actually exposes. No
upstream code is vendored, and no tool named `edit_brief_plan` is added: the MCP surface is
fixed by [docs/mcp-reference.md](mcp-reference.md), so the routing table below maps each
intent onto existing recipes, resources and tools.

## Routing table

Resolve the request to exactly one row before touching a project. If two rows match, the
narrower one wins; if none match, ask instead of improvising a filter chain.

| Intent (user wording)                      | Recipe (`kdenlive://recipes/<id>`) | Entry tools                                       | Gate                                |
| ------------------------------------------ | ---------------------------------- | ------------------------------------------------- | ----------------------------------- |
| "clean up this take", "remove mistakes"    | `rough-cut`                        | `preprocess` → `timeline_remove_clips`            | duration delta ≤ 1 frame            |
| "remove silence", "cut pauses", "dead air" | `silence-filler`                   | `preprocess --rough-cut` → import MLT             | silence spans gone, A/V in sync     |
| "fix the audio", "noise", "levels"         | `dialogue-cleanup`                 | `media_inspect` → `clip_set_effects`              | loudness/peak within target         |
| "tighten the pacing", "make it snappier"   | `pacing`                           | `timeline_trim_clip`, `timeline_set_speed`        | rhythm check on diagnostics         |
| "jump cut", "JL cut", "youtube style"      | `jl-cut`                           | `timeline_set_speed`, `transition_edit`           | no audio pops at seams              |
| "add b-roll", "cover it with footage"      | `b-roll`                           | `timeline_add_clips`, `transition_edit`           | no orphaned audio, tracks balanced  |
| "add transitions"                          | `transitions`                      | `transition_edit`                                 | `timeline_diagnostics_submit` clean |
| "match the look", "continuity"             | `color-continuity`                 | `clip_set_effects`                                | scopes sanity via diagnostics       |
| "duck the music"                           | `music-ducking`                    | `clip_set_keyframes`                              | keyframe count, no clipping         |
| "subtitles", "captions"                    | `captions`                         | `caption_generate`, `caption_edit`                | caption timing vs. audio            |
| "lower third", "name tag"                  | `lower-third`                      | `text_edit`                                       | safe-area in preview                |
| "cut for shorts/reels"                     | `shorts`                           | `timeline_query`, `render_submit`                 | aspect, duration limit              |
| "chapters", "markers"                      | `chapters`                         | `marker_edit` (or `beats --json`)                 | marker frames inside duration       |
| "export", "deliver", "master"              | `delivery`                         | `preview_submit` → `render_submit` → `job_verify` | verified artifact only              |

Read the recipe before executing it: `kdenlive://recipes/<id>` returns prerequisites, safety
notes and ordered steps. Do not rebuild those steps from memory.

## Checkpoint discipline

1. `project_checkpoint` before a stage that can damage a good state (base cut, speed ramp,
   bulk effect application, import).
2. `project_checkpoint_restore` when a stage fails validation twice. Do not stack more edits
   on top of a broken stage.
3. `project_undo`/`project_redo` for single-step corrections inside a stage; do not rebuild
   the timeline by hand.

## What this repository already covers from the sibling MCP projects

| Pattern from `felixkarevo/kdenlive-mcp` and `mhbxyz/kdenlive-mcp` | Status here                                                               |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Versioned recipes with prerequisites and safety notes             | `apps/mcp-server/src/recipes.ts`, 17 recipes, version 1                   |
| Timeline diagnostics after structural edits                       | `timeline_diagnostics_submit` + `kdenlive://timeline-diagnostics/{jobId}` |
| Render validation before delivery                                 | `render_submit` → `job_get` → `job_verify`                                |
| Project backup/restore around mutations                           | `project_checkpoint` / `project_checkpoint_restore`                       |
| Revision-guarded writes                                           | `expectedRevision` on every mutation, `REVISION_CONFLICT`                 |
| Artifact provenance                                               | `artifacts/` only after success, `job_verify` before claim                |

Nothing had to be ported: the gap was in the local, non-model tooling (media analysis,
automatic cuts, effects reachability), which is what `docs/local-toolchain.md` adds.

## Session shape

```text
1. verify      node scripts/toolchain/cli.mjs verify
2. analyse     node scripts/toolchain/cli.mjs preprocess <input> [--rough-cut] [--beats]
3. route       pick one row above, read the recipe
4. inspect     project_get + timeline_query (and media_inspect for new sources)
5. checkpoint  project_checkpoint
6. edit        batched, atomic calls with expectedRevision
7. diagnose    timeline_diagnostics_submit
8. preview     preview_submit → job_get
9. render      render_submit → job_get → job_verify
10. report     artifact path + probe summary, warnings stated explicitly
```

Steps 1-2 produce facts the model does not need to infer, steps 6-9 produce evidence the
model cannot fabricate. Keep the model work between them as small as the task allows.
