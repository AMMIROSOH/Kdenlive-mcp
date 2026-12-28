# Threat model

## Assets

- User media, project timelines, captions, and output artifacts.
- Filesystem paths and metadata that may reveal private information.
- MCP HTTP bearer tokens and client-scoped undo/job ownership.
- Host resources consumed by parsers and render processes.

## Trust boundaries

MCP clients are trusted to request edits within one configured root, but requests
are still schema/size/revision validated. Imported media and metadata may be
hostile. Kdenlive/MLT/FFmpeg are external native processes and are not considered
memory-safe components. Loopback HTTP clients must possess the bearer token.

## Controls

- Canonical/real path containment, symlink checks, and safe artifact names.
- No URL media import and no non-loopback HTTP bind.
- Bearer authentication, Host/Origin/protocol/content-type checks, body/session limits.
- Shell-free argument arrays, executable discovery without command interpolation,
  restricted child environments, timeouts, process-tree cancellation, and bounded logs.
- Exact revision preconditions, validation before commit, client-scoped undo/jobs.
- Bounded timeline responses, media discovery, preview ranges, and artifact reads.
- The optional read-only studio binds loopback only, enforces loopback Host/Origin
  and bearer-token auth on every route, and has no project mutation route: project
  data is GET-only (`/api/state`, `/api/diff`, `/api/events` SSE, bounded preview
  bytes) and the sole POST (`/api/chat`) queues bounded chat text plus an optional
  bounded structured pointer target (`kind`, `clipId`, `frame`, `timecode`,
  `label`). Projection payloads omit media filesystem paths; previews are proxied
  from the bounded content-hash cache without exposing cache paths; security headers
  include a strict CSP and frame denial.
- Wave 2 keeps the GET-only contract. `/api/revisions` and `/api/snapshot` read
  historical revisions and checkpoints from the existing store without mutating
  them; `/api/inspector` returns clip details without paths; preview stills/ranges
  accept `revision`/`checkpoint` selectors and render the historical project through
  the same bounded content-hash cache. There is no approve/revert or checkpoint
  restore route.
- Server-side media analysis for the project bin and waveforms only accepts asset
  IDs already registered in an open project, resolves them from the project store,
  requires real-path containment inside the configured allowed roots, runs FFmpeg
  with shell-free argument arrays, caches outputs under the studio state cache, and
  returns generic errors that do not disclose filesystem paths.
- `/api/job/verify` reuses output verification with the filesystem path stripped from
  the response; `/api/job/output` streams a finished output only when server-side job
  ownership metadata matches the requested project and the job has succeeded. The
  browser receives proxy URLs only, never artifact paths.

## Residual risk

- A vulnerability in Kdenlive/MLT/FFmpeg may be triggered by hostile media.
- A process running as the same OS user may read the token or project files,
  including the studio token file and the token embedded in the printed local URL.
- Stdio clients have the permissions of the launching user.
- Content analysis does not currently detect every malicious or misleading media case.
- The project has not completed an independent security audit.

Run under an unprivileged user, restrict allowed roots, keep runtimes updated, and
do not expose HTTP through port forwarding, containers, or reverse proxies.
