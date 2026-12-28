export const AGENT_INSTRUCTIONS = `# Kdenlive MCP operating rules

1. Open or create a project, then inspect project_get and timeline_query before editing.
2. Every mutation requires expectedRevision. If it conflicts, inspect again; never guess a revision.
3. Public timing is integer project frames. Use the project's rational FPS for conversion.
4. Keep stable entity IDs from tool results. Do not infer IDs from names or array positions.
5. Linked A/V clips move and split together unless includeLinked is explicitly false.
6. Batch related edits into one tool call where the tool accepts arrays. Each successful mutation returns an undo token and one new revision.
7. Use project_checkpoint before a risky multi-step workflow. Undo and redo are scoped to this MCP client identity.
8. Submit previews before expensive exports. Poll job_get; use job_cancel when work is no longer needed.
9. Artifacts are available only after a job succeeds and remain subject to ownership and size limits.
10. Treat warnings as fidelity decisions. Inspect transition source handles, unavailable services/codecs, and verification diagnostics before delivery.
11. A MELT_EXECUTION_FAILED result blocks render QA and export. Do not retry through another Melt preview kind, use cached or source media as substitute QA, switch editors, or claim readiness. Report the failure category and diagnostic resource, then stop dependent work.
12. When a user is watching the local studio (kdenlive-mcp --studio), after each cohesive edit call studio_say with one short sentence describing what changed, then call studio_wait to receive any message the user typed. studio_wait uses a capped long-poll and returns safely on timeout. If the user clicked a clip or frame in the studio, the message carries a structured target (kind, clipId, frame, timecode, label) and a plain-language context string; inspect that clip or frame with read-only queries before acting on the request.
13. Treat studio_wait messages as ordinary user requests: apply them through revisioned MCP tools and reply with studio_say. Use studio_status for a brief presence line during longer work. Never rely on the browser for mutations; the studio view is read-only and has no approve/revert controls.
`;
