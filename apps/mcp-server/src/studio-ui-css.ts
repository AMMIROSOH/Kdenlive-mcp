export const STUDIO_CSS = `/*
 * Kdenlive MCP Studio theme.
 * Palette values are taken from KDE's BreezeDark.colors (the scheme used by
 * Kdenlive on KDE) and Kdenlive's timeline defaults in timelinecontroller.cpp:
 *   Window #202326, Window alternate/Button/Header #292c30,
 *   View #141618, View alternate #1d1f22, Foreground #fcfcfc,
 *   Inactive #a1a9b1, Highlight #3daee9,
 *   LinkText(video) #1d99f3, thumbColor1 darker(150)(audio) #1c806a,
 *   Title #775dc6, Image #f67400, Slideshow #938d73.
 */
:root {
  --bg-window: #202326;
  --bg-window-alt: #292c30;
  --bg-header: #292c30;
  --bg-button: #292c30;
  --bg-view: #141618;
  --bg-view-alt: #1d1f22;
  --bg-complementary: #202326;
  --fg: #fcfcfc;
  --fg-inactive: #a1a9b1;
  --accent: #3daee9;
  --accent-dim: rgba(61, 174, 233, 0.2);
  --positive: #27ae60;
  --negative: #da4453;
  --neutral: #f67400;
  --link: #1d99f3;
  --visited: #9b59b6;
  --border-dark: #141618;
  --border-mid: #17191c;
  --monitor-bg: #535353;
  --clip-video: #1d99f3;
  --clip-audio: #1c806a;
  --clip-title: #775dc6;
  --clip-image: #f67400;
  --clip-slideshow: #938d73;
  --track-bg: #1d1f22;
  --track-head: #1b1d20;
  --track-head-active: #26333b;
  --font-ui: "Noto Sans", "Segoe UI", "DejaVu Sans", "Liberation Sans", sans-serif;
  --font-mono: "Hack", "Noto Sans Mono", "Consolas", "DejaVu Sans Mono", monospace;
}

* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body {
  margin: 0;
  height: 100%;
  overflow: hidden;
  background: var(--bg-window);
  color: var(--fg);
  font-family: var(--font-ui);
  font-size: 13px;
  line-height: 1.35;
  -webkit-font-smoothing: antialiased;
}
button, select, textarea, input { font-family: inherit; font-size: inherit; color: inherit; }
button { cursor: pointer; }
button:disabled { cursor: default; }
::-webkit-scrollbar { width: 12px; height: 12px; background: var(--bg-window); }
::-webkit-scrollbar-thumb { background: #3a3d41; border: 2px solid var(--bg-window); border-radius: 6px; }
::-webkit-scrollbar-thumb:hover { background: #4a4e53; }
::-webkit-scrollbar-corner { background: var(--bg-window); }

.kdenlive {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--bg-window);
  user-select: none;
}

/* ---- Menu bar + toolbar ---- */
.k-topbar { flex: 0 0 auto; }
.k-menubar {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 27px;
  padding: 0 10px;
  background: var(--bg-window);
  border-bottom: 1px solid var(--border-mid);
}
.brand { display: flex; align-items: center; gap: 6px; min-width: 0; }
.brand-logo { width: 17px; height: 17px; color: var(--accent); flex: 0 0 auto; }
.brand-name { font-weight: 700; font-size: 13px; letter-spacing: 0.1px; color: var(--fg); }
.brand-sub {
  font-size: 10px;
  font-weight: 600;
  color: var(--fg-inactive);
  background: var(--bg-window-alt);
  border-radius: 3px;
  padding: 1px 5px;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}
.menus { display: flex; gap: 15px; font-size: 12px; color: #dedfe0; }
.menus span { padding: 2px 1px; }
.topbar-right { margin-left: auto; display: flex; align-items: center; gap: 8px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.5px;
  border-radius: 3px;
  padding: 2px 7px;
}
.readonly-chip { color: var(--fg-inactive); background: var(--bg-window-alt); border: 1px solid #3a3d41; }
.live-chip { color: #fff; background: rgba(39, 174, 96, 0.22); border: 1px solid rgba(39, 174, 96, 0.65); }
.live-dot {
  width: 7px; height: 7px; border-radius: 50%;
  background: #2ecc71; box-shadow: 0 0 6px #2ecc71;
  animation: live-pulse 1.8s ease-in-out infinite;
}
@keyframes live-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

.k-toolbar {
  display: flex;
  align-items: center;
  gap: 14px;
  height: 40px;
  padding: 0 10px;
  background: var(--bg-window-alt);
  border-bottom: 1px solid var(--border-dark);
}
.tool-group { display: flex; align-items: center; gap: 2px; }
.tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 28px;
  padding: 0;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  color: #eff0f1;
}
.tool-btn svg { width: 19px; height: 19px; display: block; }
.tool-btn:disabled { opacity: 0.62; }
.tool-sep { width: 1px; height: 22px; background: #3a3d41; margin: 0 5px; }
.project-picker { display: flex; align-items: center; gap: 6px; margin-left: 6px; }
.project-picker label { font-size: 11px; color: var(--fg-inactive); }
.project-picker select, .quality-label select {
  background: var(--bg-button);
  color: var(--fg);
  border: 1px solid #3a3d41;
  border-radius: 3px;
  padding: 3px 8px;
  min-width: 150px;
  outline: none;
}
.project-picker select:focus, .quality-label select:focus { border-color: var(--accent); }
.presence {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-left: auto;
  font-size: 12px;
  color: #d6d9dc;
  padding: 3px 10px;
  background: rgba(0, 0, 0, 0.18);
  border: 1px solid #33373b;
  border-radius: 3px;
  max-width: 46%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.presence-dot {
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--fg-inactive); flex: 0 0 auto;
}
.presence.active .presence-dot { background: var(--accent); box-shadow: 0 0 7px var(--accent); animation: live-pulse 1.2s ease-in-out infinite; }
.presence.active { color: #fff; border-color: rgba(61, 174, 233, 0.55); }
.rev-badge {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--fg-inactive);
  background: var(--bg-window);
  border: 1px solid #33373b;
  border-radius: 3px;
  padding: 3px 8px;
  white-space: nowrap;
}
.rev-badge #rev { color: var(--fg); }

/* ---- Main area & panels ---- */
.k-main {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: stretch;
  padding: 6px 6px 0 6px;
}
.panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--bg-window);
  border: 1px solid var(--border-dark);
  border-radius: 3px;
  overflow: hidden;
}
.panel-content {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.panel.collapsed > .panel-content { display: none; }
.panel.collapsed { flex: 0 0 auto !important; min-height: 0 !important; height: auto !important; }
.panel-titlebar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 27px;
  padding: 0 9px;
  background: var(--bg-header);
  border-bottom: 1px solid var(--border-dark);
  font-size: 12px;
}
.panel-title { font-weight: 600; color: #eff0f1; letter-spacing: 0.1px; }
.panel-meta { font-size: 11px; color: var(--fg-inactive); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.panel-collapse {
  flex: 0 0 auto;
  margin-left: auto;
  width: 22px;
  height: 20px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--fg-inactive);
  border: 1px solid transparent;
  border-radius: 3px;
  transition: color 0.12s ease, border-color 0.12s ease;
}
.panel-collapse svg { width: 11px; height: 11px; display: block; transition: transform 0.12s ease; }
.panel-collapse:hover { color: var(--fg); border-color: #3a3d41; background: var(--bg-button); }
.panel.collapsed .panel-collapse svg { transform: rotate(-90deg); }

.splitter {
  flex: 0 0 6px;
  position: relative;
  background: transparent;
  touch-action: none;
  z-index: 5;
}
.splitter::after {
  content: "";
  position: absolute;
  background: transparent;
  border-radius: 2px;
  transition: background 0.12s ease;
}
.splitter-v { cursor: col-resize; }
.splitter-v::after { top: 4px; bottom: 4px; left: 2px; width: 2px; }
.splitter-h { cursor: row-resize; }
.splitter-h::after { left: 4px; right: 4px; top: 2px; height: 2px; }
.splitter:hover::after, .splitter.dragging::after, .splitter:focus-visible::after { background: var(--accent); }
.splitter:focus-visible { outline: none; }
body.resizing { user-select: none; }
.k-main.monitor-collapsed .splitter-v { display: none; }
.k-main.monitor-collapsed .monitor-panel { flex: 0 0 auto; max-width: 240px; align-self: flex-start; }
.k-main.monitor-collapsed .side-column { flex: 1 1 auto; max-width: none; }

.monitor-panel { flex: 1 1 0; min-width: 260px; min-height: 0; }
.monitor-stage {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  background: #1a1c1f;
}
.monitor-frame {
  position: relative;
  height: 100%;
  max-height: 100%;
  aspect-ratio: 16 / 9;
  max-width: 100%;
  background: var(--monitor-bg);
  border: 1px solid #0d0e10;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.monitor-frame img, .monitor-frame video {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
  display: block;
}
.monitor-frame img[src=""], .monitor-frame img:not([src]) { display: none; }
.monitor-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  text-align: center;
  color: #d3d6d9;
  background: rgba(20, 22, 24, 0.55);
  font-size: 12px;
}
.monitor-badge {
  position: absolute;
  right: 8px;
  top: 8px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.4px;
  color: #fff;
  background: rgba(39, 174, 96, 0.85);
  border-radius: 3px;
  padding: 2px 6px;
}
.transport {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 42px;
  padding: 0 10px;
  background: var(--bg-window-alt);
  border-top: 1px solid var(--border-dark);
}
.transport-left { display: flex; align-items: center; gap: 4px; }
.transport-btn {
  min-width: 30px;
  height: 26px;
  padding: 0 8px;
  background: var(--bg-button);
  color: var(--fg);
  border: 1px solid #3a3d41;
  border-radius: 3px;
  font-size: 12px;
  line-height: 1;
}
.transport-btn:hover { border-color: var(--accent); background: #30353a; }
.transport-btn.small { font-family: var(--font-mono); padding: 0 7px; color: var(--fg-inactive); }
.transport-btn.active { border-color: var(--accent); color: var(--accent); }
.timecode {
  margin: 0 auto;
  font-family: var(--font-mono);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.6px;
  color: var(--fg);
  background: var(--bg-view);
  border: 1px solid #33373b;
  border-radius: 3px;
  padding: 2px 12px;
  min-width: 142px;
  text-align: center;
}
.transport-right { display: flex; align-items: center; gap: 12px; }
.range-label { font-family: var(--font-mono); font-size: 11px; color: var(--fg-inactive); white-space: nowrap; }
.quality-label { display: flex; align-items: center; gap: 5px; font-size: 11px; color: var(--fg-inactive); }
.quality-label select { min-width: 64px; padding: 2px 5px; }

.side-column {
  flex: 0 0 var(--side-width, 430px);
  width: var(--side-width, 430px);
  max-width: 65%;
  min-width: 260px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.activity-panel { flex: 0 1 var(--activity-size, 50%); min-height: 96px; }
.chat-panel { flex: 1 1 0; min-height: 150px; }
.side-column > .splitter { flex: 0 0 6px; }
.activity-panel.collapsed, .chat-panel.collapsed { flex: 0 0 auto !important; }
.activity-feed, .chat-messages { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 6px 8px; background: var(--bg-view); }
.activity-entry {
  display: flex;
  gap: 8px;
  padding: 6px 6px;
  border-radius: 3px;
  margin-bottom: 3px;
  background: var(--bg-view-alt);
  border-left: 2px solid transparent;
}
.activity-entry.running { border-left-color: var(--accent); }
.activity-entry.succeeded { border-left-color: var(--positive); }
.activity-entry.failed { border-left-color: var(--negative); }
.activity-dot { flex: 0 0 auto; width: 8px; height: 8px; border-radius: 50%; margin-top: 4px; background: var(--fg-inactive); }
.activity-entry.running .activity-dot { background: var(--accent); animation: live-pulse 1s infinite; }
.activity-entry.succeeded .activity-dot { background: var(--positive); }
.activity-entry.failed .activity-dot { background: var(--negative); }
.activity-body { flex: 1 1 auto; min-width: 0; }
.activity-line { display: flex; align-items: baseline; gap: 6px; }
.activity-desc { font-size: 12px; color: var(--fg); overflow-wrap: anywhere; }
.activity-rev { margin-left: auto; font-family: var(--font-mono); font-size: 10px; color: var(--fg-inactive); white-space: nowrap; }
.activity-summary { font-size: 11px; color: #c7ccd0; margin-top: 1px; }
.activity-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.chip-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: #dfe2e5;
  background: #262a2e;
  border: 1px solid #34383d;
  border-radius: 3px;
  padding: 1px 5px;
}
.chip-pill .chip-label { color: var(--fg-inactive); }
.chip-pill .chip-arrow { color: var(--accent); }
.activity-empty, .chat-empty { color: var(--fg-inactive); font-size: 12px; padding: 10px 4px; text-align: center; }

.chat-messages { display: flex; flex-direction: column; gap: 6px; }
.chat-msg {
  max-width: 88%;
  padding: 5px 9px;
  border-radius: 5px;
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.chat-msg.user { align-self: flex-end; background: rgba(61, 174, 233, 0.22); border: 1px solid rgba(61, 174, 233, 0.55); color: #f3f8fc; }
.chat-msg.agent { align-self: flex-start; background: var(--bg-view-alt); border: 1px solid #33373b; color: var(--fg); }
.chat-msg-meta { display: block; font-size: 9px; color: var(--fg-inactive); margin-top: 2px; }
.chat-form { flex: 0 0 auto; display: flex; gap: 6px; padding: 6px 8px; background: var(--bg-window-alt); border-top: 1px solid var(--border-dark); }
.chat-form textarea {
  flex: 1 1 auto;
  resize: none;
  background: var(--bg-view);
  color: var(--fg);
  border: 1px solid #3a3d41;
  border-radius: 3px;
  padding: 5px 7px;
  outline: none;
  min-height: 40px;
}
.chat-form textarea:focus { border-color: var(--accent); }
.send-btn {
  background: var(--accent);
  color: #0b1116;
  border: 0;
  border-radius: 3px;
  padding: 0 14px;
  font-weight: 700;
}
.send-btn:hover { background: #54b8ec; }

/* ---- Timeline ---- */
.timeline-splitter { flex: 0 0 6px; margin: 0 6px; }
.timeline-panel {
  flex: 0 0 auto;
  height: var(--timeline-height, 34vh);
  min-height: 140px;
  max-height: calc(100vh - 230px);
  margin: 0 6px 6px;
}
.timeline-titlebar { gap: 10px; }
.timeline-tools { margin-left: auto; display: flex; align-items: center; gap: 10px; }
.tiny-btn {
  background: var(--bg-button);
  color: var(--fg);
  border: 1px solid #3a3d41;
  border-radius: 3px;
  padding: 2px 8px;
  font-size: 11px;
}
.tiny-btn:hover { border-color: var(--accent); }
.tiny-btn.active { border-color: var(--accent); color: var(--accent); background: var(--accent-dim); }
.zoom-controls { display: flex; align-items: center; gap: 5px; }
.zoom-controls input[type="range"] { width: 110px; accent-color: var(--accent); }
.timeline-body { flex: 1 1 auto; min-height: 0; display: flex; background: var(--bg-view); }
.timeline-heads {
  flex: 0 0 164px;
  width: 164px;
  background: var(--bg-window);
  border-right: 1px solid var(--border-dark);
  overflow: hidden;
  position: relative;
}
.timeline-viewport {
  flex: 1 1 auto;
  min-width: 0;
  overflow: auto;
  position: relative;
}
.timeline-canvas { position: relative; min-width: 100%; }
.head-spacer { background: var(--bg-window-alt); border-bottom: 1px solid var(--border-dark); }
.head-spacer.ruler-spacer { height: 26px; }
.head-spacer.subtitle-spacer { height: 20px; border-bottom: 1px solid #26292c; }
.track-head {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 50px;
  padding: 0 8px;
  background: var(--track-head);
  border-bottom: 1px solid var(--border-dark);
  border-left: 2px solid transparent;
  font-size: 11px;
}
.track-head.video { border-left-color: rgba(29, 153, 243, 0.75); }
.track-head.audio { border-left-color: rgba(28, 128, 106, 0.95); }
.track-head.current { background: var(--track-head-active); }
.track-tag {
  flex: 0 0 auto;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  color: #0c1114;
  border-radius: 2px;
  padding: 1px 4px;
  min-width: 22px;
  text-align: center;
}
.track-tag.video { background: var(--clip-video); }
.track-tag.audio { background: var(--clip-audio); color: #fff; }
.track-name { flex: 1 1 auto; min-width: 0; color: #e6e8ea; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.track-icons { display: flex; align-items: center; gap: 4px; color: #8c949b; }
.track-icons svg { width: 13px; height: 13px; display: block; }
.track-icons .on { color: var(--accent); }

.ruler {
  position: relative;
  height: 26px;
  background: var(--bg-window-alt);
  border-bottom: 1px solid var(--border-dark);
  cursor: ew-resize;
  overflow: hidden;
}
.ruler-tick { position: absolute; top: 0; bottom: 0; border-left: 1px solid #4a4e52; }
.ruler-tick.major { border-left-color: #777c82; }
.ruler-tick span {
  position: absolute;
  left: 4px;
  top: 3px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: #c4c8cc;
  white-space: nowrap;
}
.ruler-tick.minor { border-left-color: #35393d; }

.subtitle-row {
  position: relative;
  height: 20px;
  background: #191b1e;
  border-bottom: 1px solid var(--border-dark);
  overflow: hidden;
}
.subtitle-row:empty { display: none; }
.subtitle-item {
  position: absolute;
  top: 3px;
  height: 14px;
  border-radius: 2px;
  background: rgba(119, 93, 198, 0.85);
  border: 1px solid #1a1428;
  color: #fff;
  font-size: 9px;
  line-height: 12px;
  padding: 0 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
}
.subtitle-item.text { background: rgba(246, 116, 0, 0.82); }

.tracks { position: relative; }
.track-lane {
  position: relative;
  height: 50px;
  background: var(--track-bg);
  border-bottom: 1px solid #17191c;
  overflow: hidden;
}
.track-lane:nth-child(even) { background: #1a1c1f; }
.track-lane.locked { background-image: repeating-linear-gradient(135deg, rgba(218, 68, 83, 0.07) 0 8px, transparent 8px 16px); }
.clip {
  position: absolute;
  top: 4px;
  height: 42px;
  border: 1px solid #08090a;
  border-radius: 2px;
  background-color: var(--clip-video);
  background-image: linear-gradient(180deg, rgba(255, 255, 255, 0.18), rgba(0, 0, 0, 0.24));
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  overflow: hidden;
  cursor: pointer;
  transition: left 0.42s cubic-bezier(0.2, 0.8, 0.2, 1), width 0.42s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.35s ease;
}
.clip-label {
  position: absolute;
  left: 0; right: 0; top: 0;
  padding: 2px 5px 0 5px;
  font-size: 10.5px;
  font-weight: 600;
  color: #fff;
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.75);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.clip-meta {
  position: absolute;
  left: 5px; bottom: 2px;
  font-family: var(--font-mono);
  font-size: 9px;
  color: rgba(255, 255, 255, 0.82);
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.75);
  white-space: nowrap;
}
.clip.kind-audio { background-color: var(--clip-audio); }
.clip.kind-image { background-color: var(--clip-image); }
.clip.kind-title { background-color: var(--clip-title); }
.clip.clip-new { animation: clip-new 0.75s ease both; }
.clip.clip-moved { animation: clip-moved 0.8s ease; }
.clip.clip-trimmed { animation: clip-trimmed 0.8s ease; }
.clip.clip-changed { animation: clip-changed 0.8s ease; }
.clip.clip-removed { animation: clip-removed 0.7s ease forwards; pointer-events: none; }
@keyframes clip-new {
  0% { opacity: 0; transform: scaleY(0.6); filter: brightness(1.9); }
  35% { opacity: 1; transform: scaleY(1.06); }
  100% { opacity: 1; transform: scaleY(1); filter: brightness(1); }
}
@keyframes clip-moved {
  0% { box-shadow: 0 0 0 2px var(--accent), 0 0 14px rgba(61, 174, 233, 0.8); }
  100% { box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
}
@keyframes clip-trimmed {
  0% { box-shadow: 0 0 0 2px #fdbc4b, 0 0 14px rgba(253, 188, 75, 0.85); }
  100% { box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
}
@keyframes clip-changed {
  0% { box-shadow: 0 0 0 2px #c084fc, 0 0 14px rgba(192, 132, 252, 0.8); }
  100% { box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.08); }
}
@keyframes clip-removed {
  0% { opacity: 1; filter: brightness(1.4); }
  100% { opacity: 0; filter: brightness(0.4); transform: scaleY(0.7); }
}
.transition-mix {
  position: absolute;
  top: 6px;
  height: 38px;
  border: 1px solid #fdbc4b;
  background: repeating-linear-gradient(45deg, rgba(253, 188, 75, 0.55) 0 4px, rgba(0, 0, 0, 0.5) 4px 8px);
  border-radius: 2px;
  pointer-events: none;
  z-index: 3;
}
.markers-layer { position: absolute; left: 0; top: 0; right: 0; height: 100%; pointer-events: none; z-index: 5; }
.marker-flag {
  position: absolute;
  top: 27px;
  height: 14px;
  padding: 0 4px;
  font-size: 9px;
  line-height: 14px;
  color: #111;
  border-radius: 0 2px 2px 0;
  border-left: 2px solid #000;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.marker-line { position: absolute; top: 26px; bottom: 0; width: 1px; background: rgba(255, 255, 255, 0.18); }
.playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: #fcfcfc;
  z-index: 8;
  pointer-events: none;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.9);
}
.playhead-handle {
  position: absolute;
  top: 0;
  left: -5px;
  width: 11px;
  height: 12px;
  background: #fcfcfc;
  clip-path: polygon(0 0, 100% 0, 50% 100%);
}
.jobs-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 3px 9px;
  background: var(--bg-window-alt);
  border-top: 1px solid var(--border-dark);
  font-size: 11px;
  color: var(--fg-inactive);
  overflow-x: auto;
  white-space: nowrap;
}
.job-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 7px;
  border-radius: 3px;
  background: var(--bg-window);
  border: 1px solid #34383d;
  color: #d6d9dc;
  font-family: var(--font-mono);
  font-size: 10px;
}
.job-chip.running { border-color: var(--accent); color: #fff; }
.job-chip.succeeded { border-color: var(--positive); }
.job-chip.failed, .job-chip.cancelled { border-color: var(--negative); }

.toast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  transform: translate(-50%, 16px);
  max-width: 72vw;
  padding: 7px 14px;
  background: #2b2f33;
  border: 1px solid var(--accent);
  border-radius: 4px;
  color: #fff;
  font-size: 12px;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.55);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 50;
}
.toast.show { opacity: 1; transform: translate(-50%, 0); }
.disconnected {
  position: fixed;
  top: 34px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--negative);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 0 0 4px 4px;
  z-index: 60;
}
/* ---- Wave 2: history bar, left dock, bin, inspector, ghost, jobs ---- */
.history-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 30px;
  padding: 3px 12px;
  background: var(--bg-window);
  border-bottom: 1px solid var(--border-dark);
  font-size: 11px;
  color: var(--fg-inactive);
  white-space: nowrap;
  overflow: hidden;
}
.hb-title { font-weight: 600; color: #d6d9dc; letter-spacing: 0.4px; text-transform: uppercase; font-size: 10px; }
.history-slider { flex: 1 1 160px; min-width: 90px; accent-color: var(--accent); }
.history-readout { font-family: var(--font-mono); font-size: 11px; color: var(--fg); min-width: 92px; text-align: right; }
.history-banner {
  font-family: var(--font-mono);
  color: #fdbc4b;
  background: rgba(253, 188, 75, 0.12);
  border: 1px solid rgba(253, 188, 75, 0.5);
  border-radius: 3px;
  padding: 1px 7px;
}
.history-checkpoints { display: flex; gap: 4px; overflow-x: auto; max-width: 34vw; }
.checkpoint-chip {
  background: var(--bg-window-alt);
  color: #dfe2e5;
  border: 1px solid #3a3d41;
  border-radius: 3px;
  padding: 1px 6px;
  font-size: 10px;
}
.checkpoint-chip:hover, .checkpoint-chip.active { border-color: var(--accent); color: var(--accent); }
.live-return { border-color: var(--positive); color: #7ee2a8; }
.pin-label { display: flex; align-items: center; gap: 4px; cursor: pointer; }
.pin-label input { accent-color: var(--accent); }

.left-dock {
  flex: 0 0 var(--dock-width, 270px);
  width: var(--dock-width, 270px);
  max-width: 40%;
  min-width: 200px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.left-dock.collapsed { display: none; }
.bin-panel { flex: 0 1 var(--bin-size, 42%); min-height: 80px; }
.inspector-panel { flex: 1 1 0; min-height: 120px; }
.bin-panel.collapsed, .inspector-panel.collapsed, .jobs-panel.collapsed { flex: 0 0 auto !important; }
.left-dock > .splitter { flex: 0 0 6px; }
.left-dock + .splitter-v { flex: 0 0 6px; }
.jobs-panel { flex: 0 0 200px; min-height: 90px; max-height: 44%; }
.jobs-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 5px 7px; background: var(--bg-view); }
.jobs-empty { color: var(--fg-inactive); font-size: 12px; text-align: center; padding: 10px 4px; }
.job-row { background: var(--bg-view-alt); border: 1px solid #2c3034; border-left: 2px solid #3a3d41; border-radius: 3px; padding: 5px 7px; margin-bottom: 5px; }
.job-row.running { border-left-color: var(--accent); }
.job-row.succeeded { border-left-color: var(--positive); }
.job-row.failed, .job-row.cancelled { border-left-color: var(--negative); }
.job-row-head { display: flex; align-items: baseline; gap: 6px; }
.job-name { font-size: 11.5px; color: var(--fg); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; }
.job-kind { font-family: var(--font-mono); font-size: 9.5px; color: var(--fg-inactive); text-transform: uppercase; }
.job-state { font-family: var(--font-mono); font-size: 10px; }
.job-state.running { color: var(--accent); }
.job-state.succeeded { color: #7ee2a8; }
.job-state.failed, .job-state.cancelled { color: #ff8a95; }
.job-progress { height: 5px; margin: 4px 0 3px; background: #101214; border-radius: 3px; overflow: hidden; }
.job-progress-fill { height: 100%; background: var(--accent); transition: width 0.25s ease; }
.job-row.succeeded .job-progress-fill { background: var(--positive); }
.job-row.failed .job-progress-fill { background: var(--negative); }
.job-row-meta { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 10px; color: var(--fg-inactive); flex-wrap: wrap; }
.job-actions { display: flex; gap: 5px; margin-top: 4px; flex-wrap: wrap; }
.job-actions a.tiny-btn, .job-actions button.tiny-btn { text-decoration: none; display: inline-flex; align-items: center; }
.job-verify { margin-top: 5px; border-top: 1px solid #2c3034; padding-top: 4px; font-size: 10.5px; }
.job-verify-valid { color: #7ee2a8; font-weight: 600; }
.job-verify-invalid { color: #ff8a95; font-weight: 600; }
.job-metrics { display: grid; grid-template-columns: auto 1fr; gap: 1px 8px; margin-top: 3px; font-family: var(--font-mono); font-size: 9.5px; color: #c7ccd0; }
.job-metrics dt { color: var(--fg-inactive); }
.job-metrics dd { margin: 0; overflow-wrap: anywhere; }
.job-diagnostics { margin: 3px 0 0; padding-left: 14px; }
.job-diagnostics li { font-size: 10px; color: #e6c07b; }
.job-diagnostics li.error { color: #ff8a95; }

.bin-grid {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 6px;
  padding: 6px;
  background: var(--bg-view);
  align-content: start;
}
.bin-empty, .inspector-empty { color: var(--fg-inactive); font-size: 12px; padding: 12px 8px; text-align: center; grid-column: 1 / -1; }
.bin-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 4px;
  background: var(--bg-view-alt);
  border: 1px solid #2c3034;
  border-radius: 3px;
  cursor: pointer;
  text-align: left;
  min-width: 0;
}
.bin-card:hover { border-color: #4a4e53; }
.bin-card.active { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent-dim); }
.bin-thumb {
  position: relative;
  height: 58px;
  background: #0d0f11;
  border-radius: 2px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}
.bin-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.bin-thumb.audio-thumb { background: linear-gradient(180deg, #17352f, #12241f); }
.bin-audio-bars { display: flex; align-items: center; gap: 2px; height: 70%; }
.bin-audio-bars span { width: 3px; background: rgba(255,255,255,0.6); border-radius: 1px; }
.bin-card-name { font-size: 10.5px; color: #e6e8ea; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bin-card-meta { display: flex; align-items: center; justify-content: space-between; gap: 4px; font-family: var(--font-mono); font-size: 9px; color: var(--fg-inactive); }
.bin-badge { border-radius: 2px; padding: 0 4px; font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.3px; }
.bin-badge.used { background: rgba(39, 174, 96, 0.2); color: #7ee2a8; border: 1px solid rgba(39, 174, 96, 0.5); }
.bin-badge.unused { background: rgba(246, 116, 0, 0.16); color: #fdbc4b; border: 1px solid rgba(246, 116, 0, 0.45); }
.clip.asset-hit { outline: 2px solid #fff; outline-offset: -2px; }
.clip.asset-dim { opacity: 0.22 !important; }
.clip.clip-selected { box-shadow: 0 0 0 2px #fff, 0 0 10px rgba(255, 255, 255, 0.55); z-index: 4; }

.inspector-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 7px 9px; background: var(--bg-view); font-size: 11px; user-select: text; }
.insp-section { margin-bottom: 9px; }
.insp-title { font-size: 10px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; color: var(--fg-inactive); margin-bottom: 3px; display: flex; align-items: center; gap: 6px; }
.insp-name { font-size: 12.5px; font-weight: 600; color: var(--fg); margin-bottom: 2px; overflow-wrap: anywhere; }
.insp-rows { display: grid; grid-template-columns: minmax(70px, auto) 1fr; gap: 2px 8px; }
.insp-rows dt { color: var(--fg-inactive); }
.insp-rows dd { margin: 0; color: #e6e8ea; font-family: var(--font-mono); font-size: 10.5px; overflow-wrap: anywhere; }
.insp-effect { background: var(--bg-view-alt); border: 1px solid #2c3034; border-radius: 3px; padding: 4px 6px; margin-bottom: 4px; }
.insp-effect-head { display: flex; align-items: center; gap: 6px; }
.insp-effect-name { font-weight: 600; color: #dfe2e5; flex: 1 1 auto; overflow-wrap: anywhere; }
.insp-enabled { font-size: 9px; border-radius: 2px; padding: 0 4px; background: rgba(39,174,96,0.18); color: #7ee2a8; }
.insp-enabled.off { background: rgba(218,68,83,0.18); color: #ff8a95; }
.insp-kf { margin-top: 4px; }
.insp-kf-name { font-family: var(--font-mono); font-size: 9.5px; color: var(--fg-inactive); margin-bottom: 1px; }
.insp-kf svg { width: 100%; height: 64px; background: #0f1113; border: 1px solid #262a2e; border-radius: 2px; display: block; }
.insp-kf svg polyline { fill: none; stroke: var(--accent); stroke-width: 1.6; }
.insp-kf svg circle { fill: #fdbc4b; stroke: #111; stroke-width: 0.6; }
.insp-kf svg path.kf-marker { stroke: var(--accent); stroke-width: 1.6; fill: none; }
.insp-kf svg text { fill: #a1a9b1; font-size: 7px; font-family: var(--font-mono); }

.chat-input-wrap { flex: 1 1 auto; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.chat-target-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  align-self: flex-start;
  max-width: 100%;
  background: rgba(61, 174, 233, 0.16);
  border: 1px solid rgba(61, 174, 233, 0.55);
  border-radius: 3px;
  padding: 1px 5px 1px 7px;
  font-size: 10.5px;
  color: #cfe9fa;
  font-family: var(--font-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chat-target-chip .target-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex: 0 0 auto; }
.chat-target-chip button { background: transparent; border: 0; color: #cfe9fa; padding: 0 3px; font-size: 13px; line-height: 1; }
.chat-msg-target {
  display: inline-block;
  margin-bottom: 3px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: #cfe9fa;
  background: rgba(61, 174, 233, 0.16);
  border: 1px solid rgba(61, 174, 233, 0.45);
  border-radius: 2px;
  padding: 0 4px;
}

.ghost-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 10px;
  background: rgba(253, 188, 75, 0.12);
  border-bottom: 1px solid rgba(253, 188, 75, 0.4);
  font-size: 11px;
  color: #f7d08a;
}
.ghost-bar input { width: 130px; accent-color: #fdbc4b; }
.ghost-ends { font-family: var(--font-mono); font-size: 9.5px; color: var(--fg-inactive); }
.ghost-dot { width: 7px; height: 7px; border-radius: 50%; background: #fdbc4b; }
.ghost-clip {
  position: absolute;
  top: 2px;
  height: 46px;
  border: 1.5px dashed #fdbc4b;
  border-radius: 2px;
  background: rgba(253, 188, 75, 0.12);
  pointer-events: none;
  z-index: 2;
  font-size: 9px;
  color: #f7d08a;
  padding: 1px 3px;
  overflow: hidden;
  white-space: nowrap;
}

.clip canvas.clip-wave { position: absolute; left: 0; bottom: 0; width: 100%; height: 26px; pointer-events: none; opacity: 0.75; }
.clip.clip-selected { animation: none; }
.clip.agent-editing { box-shadow: 0 0 0 2px #fdbc4b, 0 0 14px rgba(253, 188, 75, 0.85); z-index: 6; }
.clip.agent-editing::after {
  content: "agent";
  position: absolute;
  right: 2px;
  top: 2px;
  font-size: 8px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.3px;
  color: #1b1300;
  background: #fdbc4b;
  border-radius: 2px;
  padding: 0 3px;
}
.offscreen-indicator {
  position: absolute;
  top: 34px;
  right: 12px;
  z-index: 30;
  background: #fdbc4b;
  color: #1b1300;
  border: 1px solid #ffe2a8;
  border-radius: 3px;
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
}
.timeline-panel .panel-content { position: relative; }
.activity-see-prev { margin-top: 4px; }
.see-prev-btn { font-size: 10px; padding: 1px 6px; }
.see-prev-btn.active { border-color: #fdbc4b; color: #fdbc4b; background: rgba(253, 188, 75, 0.12); }

@media (max-width: 1050px) {
  .presence { max-width: 32%; }
}
@media (max-width: 760px) {
  .k-main { flex-wrap: wrap; }
  .monitor-panel { flex: 1 1 100%; }
  .side-column { flex: 1 1 100%; width: auto; max-width: none; min-height: 220px; }
}
`;
