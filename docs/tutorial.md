# First project tutorial

1. Install the server and make `kdenlive-mcp --doctor` pass.
2. Configure an MCP client with a dedicated absolute video workspace and stable
   `--client-id`.
3. Ask the client to create a project at a child directory of that workspace.
4. Import a small local clip in managed mode and inspect the returned asset.
5. Query the empty timeline, append the clip with linked A/V, and retain the new revision.
6. Add a title or caption in project frames.
7. Submit a frame or short range preview and poll `job_get` until it succeeds.
8. Read the bounded artifact resource and review it.
9. Create a checkpoint, make further edits, and use client-scoped undo if needed.
10. Submit an FFV1 mezzanine export, then call `job_verify` before delivery.

The server resource `kdenlive://instructions` contains the concise operating rules
for agents. The acceptance workflow in `apps/mcp-server/src/acceptance-cli.ts`
implements these steps with synthetic media and is run by `pnpm mcp:acceptance`.

## Watch the agent edit (read-only studio)

The optional studio shows the agent's edits live in a Kdenlive-style browser view
with a project monitor, timeline, activity feed, and chat panel.

1. Start the server with `--studio` (stdio or HTTP transport):

   ```text
   kdenlive-mcp --root /path/to/video-workspace --client-id my-client --studio
   ```

   `--studio-port` selects the loopback port (default 7600, falling back to a
   random free port when busy). The server prints one `http://127.0.0.1:<port>/?token=...`
   URL to stderr; open that URL in a browser. The token is stored beside the
   other server state in `studio-token` and never grants any mutation route.

2. Create or open a project, then import media and add clips, markers, captions,
   or titles through MCP tools as usual. Each revision streams over SSE; the
   timeline glides/resizes/pulses changed clips, the activity feed lists the tool
   call with before/after chips, and a toast names the gesture.
3. Scrub or zoom the timeline in the browser. The project monitor renders a
   cached still at the playhead (480p range previews with an optional 720p
   setting when Melt is installed) and auto-follows the agent's edit region until
   you move the playhead yourself.
4. Type a message in Studio Chat. It waits in the mailbox until the agent calls
   `studio_wait`. The agent acts on it with normal revisioned MCP tools, replies
   with `studio_say`, and may show a one-line presence note with `studio_status`.
   The edit loop is documented in `kdenlive://instructions`.
5. Point at a clip or frame: click a clip on the timeline, or click the ruler,
   monitor frame, or timecode to select a frame. A target chip appears in the
   chat composer; the message reaches the agent through `studio_wait` with the
   structured target and a context line. Clicking a clip also opens the
   read-only Clip Inspector with timing, source, properties, effects, and SVG
   keyframe curves.
6. Explore the Project Bin (left dock): thumbnails, durations, and used/unused
   badges come from the current snapshot. Click an asset to highlight its clips
   and dim the rest. Audio clips draw server-cached waveforms; the Mute/Sound
   toggle controls audio during range playback.
7. Use the History bar to scrub revisions and checkpoint chips. Earlier states
   preview read-only with a banner and one-click Return to live; Pin keeps a
   viewed revision while the agent continues, and unpinned views return to live
   on the next revision. Each activity entry also has a "See previous" toggle
   that ghosts the previous revision over the timeline with a compare slider.
   There is no approve or revert control.
8. Watch the Render Queue panel for export and preview jobs, progress, and ETA.
   Finished exports have Verify (duration, streams, A/V sync, loudness, clipping,
   black, freeze) and Open output through the studio's proxied artifact route.
9. Transport keys work outside text inputs: Space play/pause, Left/Right step
   one frame, Home/End, J/K/L shuttle, and M mute. When an agent edit falls
   outside the visible timeline, an "agent is editing here" indicator appears.
10. The browser is read-only: project routes are GET-only and the single POST
    route (`/api/chat`) only queues chat text plus an optional target pointer.
    Every edit still requires the agent's MCP tools and `expectedRevision`.

The studio HTTP contract (`/api/state`, `/api/diff`, `/api/events`, `/api/chat`,
and bounded preview routes) is covered by `apps/mcp-server/src/studio.test.ts`;
the Melt preview integration test skips automatically when `melt` is unavailable.
