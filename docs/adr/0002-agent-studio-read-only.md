# ADR 0002: read-only "watch the agent edit" studio

- Status: Accepted
- Date: 2026-12-28
- Spec baseline: plan `agent-studio-plan.md` (copied below), stage 1 of the studio

## Context

People watching an MCP agent edit a Kdenlive project benefit from a live,
editor-familiar view: a Kdenlive-faithful timeline and monitor plus a chat
channel, while every mutation still goes through revision-checked MCP tools.
Browser-driven mutation is deliberately out of scope for stage 1.

## Decision

Add a loopback-only, token-authenticated studio server inside `apps/mcp-server`
started by `--studio` (stdio and HTTP transports), backed by `ProjectEventBus`
projection events and a chat mailbox exposed through the new `studio_wait`,
`studio_say`, and `studio_status` MCP tools. The browser gets GET-only project
state, diffs, SSE events, and bounded preview stills/ranges proxied from the
existing content-hash preview cache; the sole POST route is the chat mailbox.

Default decisions taken from the plan's open questions:

- The client is assumed Claude Code-compatible. `studio_wait` defaults to a 50 s
  long-poll and is capped at 180 s so every MCP client can use it safely.
- Range previews default to 480p with an optional 720p setting; ranges are capped
  at 1800 frames and stills default to 960 px wide.
- Browser authentication uses the existing bearer-token pattern: the studio
  prints one `http://127.0.0.1:<port>/?token=...` URL, the token is accepted as
  `Authorization: Bearer` or a local `token` query parameter, and all routes also
  enforce loopback Host/Origin checks.
- The UI palette is derived from KDE's Breeze Dark colour scheme and Kdenlive's
  `timelinecontroller.cpp` clip-colour rules, not eyeballed.

## Spec baseline

### Kdenlive MCP — "Watch the Agent Edit" Studio (read-only, stage 1)

Goal: a local web view, inside the kdenlive-mcp repo, that shows an MCP agent editing a video
project live on a Kdenlive-faithful timeline + monitor, with a chat panel beside it. Browser is
strictly read-only in stage 1; every mutation still goes through MCP tools with revision checks.

#### Shape

```
  MCP client (Claude Code / Codex / any)               browser (localhost)
              │  MCP tools (unchanged, + 3 studio tools)        │  GET + SSE + POST /chat
              ▼                                                 ▼
  ┌──────────────────────── apps/mcp-server ─────────────────────────┐
  │  WorkspaceService  (projects, revisions, jobs, previews)         │
  │  ProjectEventBus   (new: revision, job, tool-call events)        │
  │  StudioServer      (new: loopback-only HTTP + SSE + token auth)  │
  └──────────────────────────────────────────────────────────────────┘
                             │
        packages/render-core (stills, range previews), project-core (snapshots, diff)
```

- Same binary: `kdenlive-mcp --studio` (stdio) or `--http --studio` starts the studio server on a
  loopback port (default 7600, random fallback), prints one URL containing a one-time token.
- Studio HTTP surface is GET-only for project data; the sole POST is the chat mailbox.
- Previews are proxied through the studio server from the existing bounded artifacts dir — no raw
  filesystem paths are exposed, and allowed-root containment still holds.

#### What the browser sees

##### Kdenlive-look UI (theme)

- Palette and typography derived from Kdenlive's actual Breeze Dark scheme, not eyeballed:
  window chrome, toolbar, monitor panel, timeline ruler, track heads, clip colours (video/audio/title),
  selection and playhead accent, and Kdenlive's Qt font stack.
- Layout mirrors Kdenlive's main window: menu/toolbar strip, project monitor on top with transport
  controls, timeline below with V/A track heads (name, mute, lock icons), and a job queue panel.
- Verified with a side-by-side screenshot check against a real Kdenlive window before it's called done.

##### Live editing

- **Timeline mirror**: tracks, clips, transitions, markers, captions, titles; scrub + zoom + horizontal
  scroll; playhead follows the agent's edit region unless the user pins it themselves.
- **Change animation**: each new revision is diffed and animated — moved clips glide, trimmed clips
  resize, new clips fade in and pulse, removed clips fade out. A short toast names the gesture
  ("trimmed clip to 00:00:04.2 · rev 17").
- **Agent activity feed**: tool call → a plain sentence and before/after chips, grouped per gesture.
  Undo/redo and checkpoint restores show as such.
- **Presence line**: "agent is applying set_speed to clip_3…" from tool-call start/end events.

##### Monitor

- Frame-accurate still at the playhead (melt), debounced on scrub, low-res (~480p).
- "Play range" low-res mp4 preview for the region being worked on, generated lazily and cached by the
  same content hash the preview cache already uses; cancelled when the revision moves on.
- Playback controls: play/pause, step frame, timecode readout, in/out points.

##### Chat with the agent

- Browser posts to a mailbox; the agent consumes it through three new MCP tools:
  - `studio_wait` — long-poll (capped) until a user message or a revision lands; returns the message.
  - `studio_say` — agent writes a short reply/status that appears in the chat.
  - `studio_status` — optional one-liner shown in the presence line.
- `instructions.ts` is updated so any connected MCP client learns the loop:
  edit → `studio_say` → `studio_wait` (if user is watching).
- Outbound messages are queued while the agent is busy and delivered at its next wait — the chat is
  never a dead end. If a client never calls `studio_*`, the view still works as a read-only monitor.

#### Stages

1. **Event bus + projection API** — revision/job/diff events from `WorkspaceService`; `/state`,
   `/diff`, `/events` (SSE); contract tests.
2. **Read-only Kdenlive UI** — timeline + monitor frame + activity feed with live updates, scrubbing,
   zoom, theme tokens; screenshot parity pass.
3. **Preview pipeline** — debounced stills, lazy range previews, priority below explicit render jobs,
   cache hits surfaced in the UI.
4. **Chat mailbox** — `studio_wait` / `studio_say` / `studio_status`, instructions update, presence line.
5. **Polish + docs** — install/tutorial section, threat-model note (loopback, token, read-only
   guarantee), e2e test with a scripted agent session.

#### Out of scope for stage 1 (stage 2+ candidates)

- Any mutation from the browser (drag clips, properties, apply/approve, revert-to-checkpoint).
- Pointing at a clip/timecode to comment, or "looks good / hold" one-click replies.
- Media bin, effect stack inspector, caption editor, export presets.
- Multi-user sessions, cloud hosting, auth beyond loopback + token.

#### Open questions (resolved)

1. Which client is attached while you watch — Claude Code, Codex, something else? Determines how
   `studio_wait` long-poll is tuned and tested. — Resolved: assume Claude Code-compatible clients
   and keep every `studio_wait` call within a 180 s cap (50 s default).
2. Is a low-res (~480p) range preview fast enough to be the default, or do you want a 720p option? —
   Resolved: 480p is the default and the monitor offers a 720p option.

## Consequences

- The studio adds no new write surface: mutations remain MCP-only and revision-checked; HTTP
  handlers for project data have no POST/PUT/PATCH/DELETE route.
- Preview requests reuse `PreviewPipeline`'s content-hash cache, so repeated scrubs and range plays
  are cache hits even across browser reloads.
- Text overlays may be slow to render through MLT on some Windows builds; the studio surfaces
  preview failures without exposing filesystem paths, and stills/range previews continue to work
  for projects without those producers.
