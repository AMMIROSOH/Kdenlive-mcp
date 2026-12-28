# ADR 0003: read-only studio wave 2 (pointing, history, inspector, bin, waveforms, jobs, ergonomics)

- Status: Accepted
- Date: 2026-12-28
- Builds on: ADR 0002 / PR #14 read-only studio
- Scope: read-only browser features only; no checkpoint approve/revert and no browser mutation

## Context

Wave 1 delivered a loopback-only, token-authenticated read-only studio: Kdenlive-style
timeline/monitor, SSE projection events, bounded previews, and a chat mailbox. Stage 2
candidates from the original plan (pointing at clips/frames, media bin, effect stack
inspector, revision/checkpoint history, job queue) are ready to land, while browser
mutations — including any checkpoint approve/revert action — remain explicitly out of
scope.

The studio must keep its single write surface: the chat mailbox POST. Every new
project-data or media route must stay GET-only, loopback-only, token-authenticated,
security-header wrapped, bounded, and free of raw filesystem paths.

## Decision

Add read-only read paths and UI surfaces that reuse the existing projection, diff,
event-bus, job and verification systems:

- **Read-only history in `ProjectStore`**: `listRevisions`, `projectAtRevision`,
  `listCheckpoints`, and `projectAtCheckpoint` deserialize existing SQLite history
  without mutating it. `WorkspaceService.studioRevisions` overlaps revision summaries
  with `ProjectEventBus` diff summaries; `studioSnapshotAt` projects any revision or
  checkpoint through `buildStudioSnapshot` and `diffStudioSnapshots`. New GET routes:
  `/api/revisions` and `/api/snapshot` (revision or checkpoint selector). Stills and
  range previews accept the same `revision`/`checkpoint` selectors and render through the
  existing content-hash `PreviewPipeline` cache.
- **Point at the picture**: timeline clips, the ruler, monitor frame, and timecode select
  a structured target (`kind`, `clipId`, `frame`, `timecode`, `label`) held in browser
  state only. The chat composer shows a target chip and the existing `POST /api/chat`
  accepts an optional, bounded `target` object; `StudioMailbox` stores it on the message
  and derives a plain-language `context` string delivered by `studio_wait`. No new POST
  route.
- **Before/after ghost**: each activity entry exposes a "see previous" toggle that fetches
  `/api/snapshot?revision=N-1` and overlays the previous revision's timeline as
  translucent ghost clips with a previous/current crossfade slider, using the diff and
  snapshot data already emitted per revision.
- **Revision time machine**: a history bar scrubs the revision list from `/api/revisions`
  and checkpoint chips from the same payload. Viewing an earlier revision replaces only
  the displayed snapshot with a "viewing rev N — read-only" banner, a one-click Return to
  live button, and an opt-in Pin; unpinned views return to live automatically on the next
  revision event. There is no restore/approve/revert call.
- **Clip inspector**: `buildStudioClipDetail` projects properties, effect stack with
  parameters/keyframes, timing, source probe metadata (no paths), and property keyframes.
  GET `/api/inspector` serves it for the selected clip and the UI draws keyframe curves as
  SVG.
- **Project bin**: `StudioAsset` gains duration, resolution, used flag and clip count
  computed from the snapshot's clip references. GET `/api/asset/thumbnail` renders a
  bounded PNG thumbnail with FFmpeg from the asset's resolved media path, after real-path
  containment within the workspace allowed roots, cached under the studio state's
  media cache. Clicking an asset highlights matching timeline clips and dims others.
- **Waveforms and audio**: GET `/api/waveform` analyses audio through FFmpeg into PCM
  within the same containment boundary, reduces to bounded peak buckets, and caches JSON
  under the media cache. The UI draws peaks on audio clips. Range previews keep the
  existing chunked, prefetched, abortable playback pipeline and encode audio (`acodec=aac`)
  so the Mute/Sound toggle controls real playback audio.
- **Render queue and verification**: `StudioJobView` gains `outputName` and `verify` from
  existing job ownership metadata; the event bus continues to be the single source for
  job rows (state, progress) with client-computed ETA. Two GET routes proxy finished job
  outputs: `/api/job/verify` reuses `verifyOutput` (duration, video/audio streams, A/V
  sync, loudness, clipping, black, freeze) with `path` stripped and results cached, and
  `/api/job/output` streams the output only when the job belongs to the project and has
  succeeded. Both derive paths exclusively from server-side job ownership metadata.
- **Kdenlive ergonomics**: transport keyboard shortcuts (Space, arrows, Home/End, J/K/L
  shuttle, M mute) are ignored while focus is in inputs/textareas; revision diffs ring the
  changed clips and show an off-screen "agent is editing here" indicator when the edit
  region is outside the timeline viewport.
- **Layout and playback invariants**: new panels (bin, inspector, render queue) join the
  existing splitter/collapse/localStorage persistence model without changing the stored
  schema. The chunked playback fixes (project frame rate, prefetch, abortable renders,
  transition-aware boundaries) are untouched.

## Consequences

- Read-only stays structural: the only non-GET route remains `POST /api/chat`, which
  accepts bounded text plus an optional bounded target. History, inspector, bin,
  waveform, thumbnail, verification, and output routes are GET-only and enforce loopback
  Host/Origin, token auth, and the strict CSP/security headers.
- Media analysis (thumbnails/waveforms) executes only FFmpeg with shell-free argument
  arrays on assets already registered in an open project, after real-path containment in
  the configured allowed roots; no client-supplied paths are accepted. Error responses
  omit filesystem paths.
- Output serving is restricted to succeeded jobs owned by the requested project; browser
  clients never receive an artifact path, only a proxied URL.
- Checkpoint listing is observational only. There is no approve/revert route or UI
  control.
