export const STUDIO_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kdenlive MCP Studio — read-only</title>
<link rel="stylesheet" href="/app.css?token=__STUDIO_TOKEN__">
</head>
<body data-token="__STUDIO_TOKEN__">
<div id="app" class="kdenlive">
  <header class="k-topbar">
    <div class="k-menubar">
      <div class="brand">
        <svg class="brand-logo" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2v10h14V7H5zm3 2.5 6 2.5-6 2.5v-5z" fill="currentColor"/>
        </svg>
        <span class="brand-name">Kdenlive</span>
        <span class="brand-sub">MCP Studio</span>
      </div>
      <nav class="menus" aria-label="Kdenlive menu (read-only)">
        <span>File</span><span>Edit</span><span>View</span><span>Timeline</span><span>Monitor</span><span>Settings</span><span>Help</span>
      </nav>
      <div class="topbar-right">
        <span class="chip readonly-chip">READ-ONLY</span>
        <span class="chip live-chip"><span class="live-dot"></span>LIVE</span>
      </div>
    </div>
    <div class="k-toolbar" role="toolbar" aria-label="Kdenlive toolbar (mirrored, read-only)">
      <div class="tool-group">
        <button class="tool-btn" disabled title="New project (view only)"><svg viewBox="0 0 24 24"><path d="M6 2h8l4 4v16H6z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
        <button class="tool-btn" disabled title="Open project (view only)"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v10H3z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>
        <button class="tool-btn" disabled title="Save (view only)"><svg viewBox="0 0 24 24"><path d="M5 4h12l2 2v14H5zM8 4v5h7V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
        <span class="tool-sep"></span>
        <button class="tool-btn" disabled title="Undo (view only)"><svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5M4 12h9a6 6 0 0 1 6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="tool-btn" disabled title="Redo (view only)"><svg viewBox="0 0 24 24"><path d="m15 7 5 5-5 5M20 12h-9a6 6 0 0 0-6 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <span class="tool-sep"></span>
        <button class="tool-btn" disabled title="Add clip (view only)"><svg viewBox="0 0 24 24"><path d="M4 6h16v12H4zM9 10v4M12 9v6M15 10v4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
        <button class="tool-btn" disabled title="Add title (view only)"><svg viewBox="0 0 24 24"><path d="M5 6h14M12 6v13M8 19h8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <button class="tool-btn" disabled title="Razor tool (view only)"><svg viewBox="0 0 24 24"><path d="M6 4 18 20M18 4 6 20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <span class="tool-sep"></span>
        <button class="tool-btn" disabled title="Render (view only)"><svg viewBox="0 0 24 24"><path d="M4 7h16v10H4zM9 10l5 2-5 2z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
      </div>
      <div class="project-picker">
        <label for="project-select">Project</label>
        <select id="project-select" aria-label="Open project"></select>
      </div>
      <div class="presence" id="presence">
        <span class="presence-dot"></span>
        <span id="presence-text">connecting…</span>
      </div>
      <div class="rev-badge">rev <span id="rev">–</span></div>
    </div>
  </header>

  <div class="history-bar" id="history-bar">
    <span class="hb-title">History</span>
    <button id="btn-live" class="tiny-btn live-return" hidden>&#9679; Return to live</button>
    <span id="history-banner" class="history-banner" hidden></span>
    <input id="history-slider" class="history-slider" type="range" min="0" max="0" value="0" aria-label="Revision time machine">
    <span id="history-readout" class="history-readout">rev –</span>
    <span id="history-checkpoints" class="history-checkpoints"></span>
    <label class="pin-label" title="Stay on this revision when the agent creates new ones"><input type="checkbox" id="history-pin"> Pin</label>
  </div>

  <div class="k-main">
    <div class="left-dock" id="left-dock">
      <section class="panel bin-panel" data-panel="bin" data-name="Project Bin">
        <div class="panel-titlebar">
          <span class="panel-title">Project Bin</span>
          <span class="panel-meta" id="bin-meta"></span>
          <button class="panel-collapse" data-collapse="bin" title="Collapse Project Bin" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="panel-content">
          <div class="bin-grid" id="bin-grid"></div>
        </div>
      </section>
      <div class="splitter splitter-h" data-split="bin" role="separator" aria-orientation="horizontal" title="Drag to resize · double-click to reset"></div>
      <section class="panel inspector-panel" data-panel="inspector" data-name="Clip Inspector">
        <div class="panel-titlebar">
          <span class="panel-title">Clip Inspector</span>
          <span class="panel-meta" id="inspector-meta"></span>
          <button class="panel-collapse" data-collapse="inspector" title="Collapse Clip Inspector" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="panel-content">
          <div class="inspector-body" id="inspector-body"></div>
        </div>
      </section>
    </div>
    <div class="splitter splitter-v" data-split="dock" role="separator" aria-orientation="vertical" title="Drag to resize · double-click to reset"></div>
    <section class="panel monitor-panel" data-panel="monitor" data-name="Project Monitor">
      <div class="panel-titlebar">
        <span class="panel-title">Project Monitor</span>
        <span class="panel-meta" id="monitor-meta"></span>
        <button class="panel-collapse" data-collapse="monitor" title="Collapse Project Monitor" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
      <div class="panel-content">
        <div class="monitor-stage">
          <div class="monitor-frame" id="monitor-frame">
            <img id="monitor-image" alt="Frame at playhead" draggable="false">
            <video id="monitor-video" playsinline preload="auto" hidden></video>
            <div class="monitor-placeholder" id="monitor-placeholder">Loading preview…</div>
            <div class="monitor-badge" id="monitor-badge" hidden>cached</div>
          </div>
        </div>
        <div class="transport">
          <div class="transport-left">
            <button id="btn-play" class="transport-btn" title="Play from playhead">&#9654;</button>
            <button id="btn-step-back" class="transport-btn" title="Step one frame back">&#9664;</button>
            <button id="btn-step-forward" class="transport-btn" title="Step one frame forward">&#9654;</button>
            <button id="btn-set-in" class="transport-btn small" title="Set in point">[</button>
            <button id="btn-set-out" class="transport-btn small" title="Set out point">]</button>
            <button id="btn-mute" class="transport-btn small" title="Preview audio: muted">Muted</button>
          </div>
          <div class="timecode" id="timecode">00:00:00:00</div>
          <div class="transport-right">
            <span class="range-label" id="range-label">in – · out –</span>
            <label class="quality-label">preview
              <select id="quality-select">
                <option value="480p">480p</option>
                <option value="720p">720p</option>
              </select>
            </label>
          </div>
        </div>
      </div>
    </section>
    <div class="splitter splitter-v" data-split="side" role="separator" aria-orientation="vertical" title="Drag to resize · double-click to reset"></div>

    <aside class="side-column">
      <section class="panel activity-panel" data-panel="activity" data-name="Agent Activity">
        <div class="panel-titlebar">
          <span class="panel-title">Agent Activity</span>
          <span class="panel-meta" id="activity-count"></span>
          <button class="panel-collapse" data-collapse="activity" title="Collapse Agent Activity" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="panel-content">
          <div class="activity-feed" id="activity-feed"></div>
        </div>
      </section>
      <div class="splitter splitter-h" data-split="activity" role="separator" aria-orientation="horizontal" title="Drag to resize · double-click to reset"></div>
      <section class="panel chat-panel" data-panel="chat" data-name="Studio Chat">
        <div class="panel-titlebar">
          <span class="panel-title">Studio Chat</span>
          <span class="panel-meta">talk to the agent</span>
          <button class="panel-collapse" data-collapse="chat" title="Collapse Studio Chat" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="panel-content">
          <div class="chat-messages" id="chat-messages"></div>
          <form class="chat-form" id="chat-form">
            <div class="chat-input-wrap">
              <div id="chat-target-chip" class="chat-target-chip" hidden>
                <span class="target-dot"></span>
                <span id="chat-target-label"></span>
                <button id="chat-target-clear" type="button" title="Clear pointer" aria-label="Clear pointer">&times;</button>
              </div>
              <textarea id="chat-input" rows="2" maxlength="4000" placeholder="Message the agent while it edits…"></textarea>
            </div>
            <button type="submit" class="send-btn">Send</button>
          </form>
        </div>
      </section>
      <div class="splitter splitter-h" data-split="jobs" role="separator" aria-orientation="horizontal" title="Drag to resize · double-click to reset"></div>
      <section class="panel jobs-panel" data-panel="jobs" data-name="Render Queue">
        <div class="panel-titlebar">
          <span class="panel-title">Render Queue</span>
          <span class="panel-meta" id="jobs-count"></span>
          <button class="panel-collapse" data-collapse="jobs" title="Collapse Render Queue" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="panel-content">
          <div class="jobs-list" id="jobs-list"></div>
        </div>
      </section>
    </aside>
  </div>
  <div class="splitter splitter-h timeline-splitter" data-split="timeline" role="separator" aria-orientation="horizontal" title="Drag to resize timeline · double-click to reset"></div>

  <section class="panel timeline-panel" data-panel="timeline" data-name="Timeline">
    <div class="panel-titlebar timeline-titlebar">
      <span class="panel-title">Timeline</span>
      <span class="panel-meta" id="timeline-status"></span>
      <div class="timeline-tools">
        <button id="btn-follow" class="tiny-btn active" title="Follow the agent's latest edit">Follow agent</button>
        <span class="zoom-controls">
          <button id="btn-zoom-out" class="tiny-btn" title="Zoom out">&#8722;</button>
          <input id="zoom-slider" type="range" min="2" max="160" value="24" aria-label="Timeline zoom">
          <button id="btn-zoom-in" class="tiny-btn" title="Zoom in">+</button>
        </span>
      </div>
      <button class="panel-collapse" data-collapse="timeline" title="Collapse Timeline" aria-expanded="true"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    </div>
    <div class="panel-content">
      <div class="ghost-bar" id="ghost-bar" hidden>
        <span class="ghost-dot"></span>
        <span id="ghost-label"></span>
        <input id="ghost-slider" type="range" min="0" max="100" value="50" aria-label="Compare previous and current revision">
        <span class="ghost-ends">previous</span>
        <span class="ghost-ends">current</span>
        <button id="ghost-close" class="tiny-btn" type="button" title="Close ghost overlay">&times;</button>
      </div>
      <div class="timeline-body">
        <div class="timeline-heads" id="timeline-heads"></div>
        <div class="timeline-viewport" id="timeline-viewport">
          <div class="timeline-canvas" id="timeline-canvas">
            <div class="ruler" id="ruler"></div>
            <div class="subtitle-row" id="subtitle-row"></div>
            <div class="tracks" id="tracks"></div>
            <div class="markers-layer" id="markers-layer"></div>
            <div class="playhead" id="playhead"><div class="playhead-handle"></div></div>
          </div>
        </div>
      </div>
      <button id="offscreen-indicator" class="offscreen-indicator" hidden type="button"></button>
      <div class="jobs-bar" id="jobs-bar"></div>
    </div>
  </section>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <div class="disconnected" id="disconnected" hidden>Reconnecting to studio…</div>
</div>
<script src="/app.js?token=__STUDIO_TOKEN__" defer></script>
</body>
</html>`;
