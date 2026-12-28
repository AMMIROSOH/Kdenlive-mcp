export const STUDIO_JS = `(function () {
  'use strict';

  var token = document.body.getAttribute('data-token') || new URLSearchParams(location.search).get('token') || '';
  function $(id) { return document.getElementById(id); }

  var state = {
    projectId: null,
    projects: [],
    snapshot: null,
    live: null,
    previous: null,
    diff: null,
    diffByRevision: {},
    activity: [],
    jobs: [],
    chat: [],
    chatSeen: {},
    presence: { active: false, text: 'agent is idle' },
    preview: { melt: false, ffmpeg: false },
    playhead: 0,
    inPoint: null,
    outPoint: null,
    pixelsPerSecond: 24,
    followAgent: true,
    stillAbort: null,
    stillTimer: null,
    stillSeq: 0,
    stillUrl: null,
    rangeAbort: null,
    videoUrl: null,
    playing: false,
    playToken: 0,
    playFps: 30,
    playDurationLimit: 0,
    chunks: [],
    chunkIndex: 0,
    nextChunkPromise: null,
    nextChunkFor: null,
    previewMuted: true,
    rangeStart: 0,
    rangeEnd: 0,
    laneEls: {},
    laneOrder: [],
    clipEls: {},
    loaded: false,
    toastTimer: null,
    history: { revisions: [], checkpoints: [], currentRevision: null },
    historyView: null,
    historySeq: 0,
    historySliderTimer: null,
    ghost: null,
    selection: null,
    inspector: null,
    inspectorClipId: null,
    assetFilter: null,
    waveforms: {},
    waveformPending: {},
    thumbs: {},
    jobVerify: {},
    agentEdit: null,
    shuttle: { timer: null, direction: 0, speed: 1 },
    clipById: {},
    assetById: {},
    jobTimer: null
  };

  var LAYOUT_KEY = 'kdenlive-studio-layout-v1';
  var layout = {
    sideWidth: 430,
    timelineHeight: 0,
    activitySize: 50,
    dockWidth: 270,
    binSize: 42,
    collapsed: { monitor: false, activity: false, chat: false, timeline: false, bin: false, inspector: false, jobs: false },
    zoom: 24,
    muted: true
  };

  var ICONS = {
    lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
    speaker: '<svg viewBox="0 0 24 24"><path d="M4 10h4l5-4v12l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/></svg>'
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function loadLayout() {
    try {
      var raw = localStorage.getItem(LAYOUT_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      if (typeof saved.sideWidth === 'number' && isFinite(saved.sideWidth)) layout.sideWidth = saved.sideWidth;
      if (typeof saved.timelineHeight === 'number' && isFinite(saved.timelineHeight)) layout.timelineHeight = saved.timelineHeight;
      if (typeof saved.activitySize === 'number' && isFinite(saved.activitySize)) layout.activitySize = saved.activitySize;
      if (typeof saved.dockWidth === 'number' && isFinite(saved.dockWidth)) layout.dockWidth = saved.dockWidth;
      if (typeof saved.binSize === 'number' && isFinite(saved.binSize)) layout.binSize = saved.binSize;
      if (saved.collapsed && typeof saved.collapsed === 'object') {
        ['monitor', 'activity', 'chat', 'timeline', 'bin', 'inspector', 'jobs'].forEach(function (key) {
          layout.collapsed[key] = !!saved.collapsed[key];
        });
      }
      if (typeof saved.zoom === 'number' && isFinite(saved.zoom)) layout.zoom = Math.max(2, Math.min(160, saved.zoom));
      if (typeof saved.muted === 'boolean') layout.muted = saved.muted;
    } catch (e) {}
  }

  function saveLayout() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {}
  }

  function clampSideWidth(px) {
    var max = Math.min(760, Math.round(window.innerWidth * 0.62));
    return Math.max(260, Math.min(Math.max(260, max), Math.round(px)));
  }

  function clampTimelineHeight(px) {
    var max = Math.max(160, window.innerHeight - 230);
    return Math.max(140, Math.min(max, Math.round(px)));
  }
  function clampDockWidth(px) {
    return Math.max(200, Math.min(360, Math.round(px)));
  }

  function applyLayout() {
    var app = $('app');
    if (layout.sideWidth > 0) app.style.setProperty('--side-width', clampSideWidth(layout.sideWidth) + 'px');
    if (layout.timelineHeight > 0) app.style.setProperty('--timeline-height', clampTimelineHeight(layout.timelineHeight) + 'px');
    else app.style.removeProperty('--timeline-height');
    layout.activitySize = Math.max(18, Math.min(82, layout.activitySize));
    layout.binSize = Math.max(20, Math.min(75, layout.binSize));
    app.style.setProperty('--activity-size', layout.activitySize + '%');
    app.style.setProperty('--dock-width', clampDockWidth(layout.dockWidth) + 'px');
    app.style.setProperty('--bin-size', layout.binSize + '%');
    ['monitor', 'activity', 'chat', 'timeline', 'bin', 'inspector', 'jobs'].forEach(function (key) {
      var collapsed = !!layout.collapsed[key];
      var panel = document.querySelector('.panel[data-panel="' + key + '"]');
      if (panel) panel.classList.toggle('collapsed', collapsed);
      var button = document.querySelector('.panel-collapse[data-collapse="' + key + '"]');
      if (button) {
        button.setAttribute('aria-expanded', String(!collapsed));
        var name = panel && panel.getAttribute('data-name') ? panel.getAttribute('data-name') : key;
        button.title = (collapsed ? 'Expand ' : 'Collapse ') + name;
      }
    });
    var main = document.querySelector('.k-main');
    if (main) main.classList.toggle('monitor-collapsed', !!layout.collapsed.monitor);
    var timelineSplitter = document.querySelector('.splitter[data-split="timeline"]');
    if (timelineSplitter) timelineSplitter.style.display = layout.collapsed.timeline ? 'none' : '';
    var activitySplitter = document.querySelector('.splitter[data-split="activity"]');
    if (activitySplitter) activitySplitter.style.display = (layout.collapsed.activity || layout.collapsed.chat) ? 'none' : '';
    var jobsSplitter = document.querySelector('.splitter[data-split="jobs"]');
    if (jobsSplitter) jobsSplitter.style.display = (layout.collapsed.chat || layout.collapsed.jobs) ? 'none' : '';
    var binSplitter = document.querySelector('.splitter[data-split="bin"]');
    if (binSplitter) binSplitter.style.display = (layout.collapsed.bin || layout.collapsed.inspector) ? 'none' : '';
    var leftDock = document.querySelector('.left-dock');
    if (leftDock) leftDock.classList.toggle('collapsed', layout.collapsed.bin && layout.collapsed.inspector);
    var dockSplitter = document.querySelector('.splitter[data-split="dock"]');
    if (dockSplitter) dockSplitter.style.display = (layout.collapsed.bin && layout.collapsed.inspector) ? 'none' : '';
  }

  function bindSplitters() {
    var splitters = document.querySelectorAll('.splitter');
    for (var i = 0; i < splitters.length; i++) {
      (function (splitter) {
        splitter.addEventListener('pointerdown', function (event) {
          if (event.button !== 0) return;
          var mode = splitter.getAttribute('data-split');
          if (mode === 'side' && layout.collapsed.monitor) return;
          if (mode === 'timeline' && layout.collapsed.timeline) return;
          if (mode === 'activity' && (layout.collapsed.activity || layout.collapsed.chat)) return;
          if (mode === 'jobs' && (layout.collapsed.chat || layout.collapsed.jobs)) return;
          if (mode === 'bin' && (layout.collapsed.bin || layout.collapsed.inspector)) return;
          if (mode === 'dock' && (layout.collapsed.bin && layout.collapsed.inspector)) return;
          event.preventDefault();
          var startX = event.clientX;
          var startY = event.clientY;
          var app = $('app');
          var sideColumn = document.querySelector('.side-column');
          var activityPanel = document.querySelector('.activity-panel');
          var timelinePanel = document.querySelector('.timeline-panel');
          var leftDock = document.querySelector('.left-dock');
          var binPanel = document.querySelector('.bin-panel');
          var startSide = sideColumn.getBoundingClientRect().width;
          var startTimeline = timelinePanel.getBoundingClientRect().height;
          var sideHeight = sideColumn.getBoundingClientRect().height - 6;
          var startActivity = activityPanel.getBoundingClientRect().height;
          var startDock = leftDock ? leftDock.getBoundingClientRect().width : 270;
          var dockHeight = leftDock ? leftDock.getBoundingClientRect().height - 6 : 1;
          var startBin = binPanel ? binPanel.getBoundingClientRect().height : 1;
          var move = function (ev) {
            if (mode === 'side') {
              layout.sideWidth = clampSideWidth(startSide - (ev.clientX - startX));
              app.style.setProperty('--side-width', clampSideWidth(layout.sideWidth) + 'px');
            } else if (mode === 'timeline') {
              layout.timelineHeight = clampTimelineHeight(startTimeline - (ev.clientY - startY));
              app.style.setProperty('--timeline-height', clampTimelineHeight(layout.timelineHeight) + 'px');
            } else if (mode === 'activity') {
              var next = startActivity + (ev.clientY - startY);
              layout.activitySize = Math.max(18, Math.min(82, (next / (sideHeight || 1)) * 100));
              app.style.setProperty('--activity-size', layout.activitySize + '%');
            } else if (mode === 'dock') {
              layout.dockWidth = clampDockWidth(startDock + (ev.clientX - startX));
              app.style.setProperty('--dock-width', layout.dockWidth + 'px');
            } else if (mode === 'bin') {
              var binNext = startBin + (ev.clientY - startY);
              layout.binSize = Math.max(20, Math.min(75, (binNext / (dockHeight || 1)) * 100));
              app.style.setProperty('--bin-size', layout.binSize + '%');
            }
          };
          var end = function () {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            splitter.classList.remove('dragging');
            document.body.classList.remove('resizing');
            document.body.style.cursor = '';
            saveLayout();
          };
          splitter.classList.add('dragging');
          document.body.classList.add('resizing');
          document.body.style.cursor = mode === 'side' ? 'col-resize' : 'row-resize';
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
        });
        splitter.addEventListener('dblclick', function () {
          var mode = splitter.getAttribute('data-split');
          if (mode === 'side') layout.sideWidth = 430;
          else if (mode === 'timeline') layout.timelineHeight = 0;
          else if (mode === 'activity') layout.activitySize = 50;
          else if (mode === 'dock') layout.dockWidth = 270;
          else if (mode === 'bin') layout.binSize = 42;
          applyLayout();
          saveLayout();
        });
      })(splitters[i]);
    }
    var buttons = document.querySelectorAll('.panel-collapse');
    for (var j = 0; j < buttons.length; j++) {
      buttons[j].addEventListener('click', function () {
        var key = this.getAttribute('data-collapse');
        if (!key) return;
        layout.collapsed[key] = !layout.collapsed[key];
        applyLayout();
        saveLayout();
        if (key === 'timeline' && !layout.collapsed.timeline) {
          window.requestAnimationFrame(function () { renderTimeline(null, null); });
        }
        if ((key === 'bin' || key === 'inspector') && !document.querySelector('.left-dock').classList.contains('collapsed')) {
          window.requestAnimationFrame(function () { renderTimeline(null, null); });
        }
      });
    }
    window.addEventListener('resize', function () {
      applyLayout();
    });
  }

  function api(path, params) {
    var all = {};
    var key;
    if (params) { for (key in params) { if (Object.prototype.hasOwnProperty.call(params, key)) all[key] = params[key]; } }
    all.token = token;
    var query = [];
    for (key in all) {
      if (Object.prototype.hasOwnProperty.call(all, key) && all[key] !== undefined && all[key] !== null) {
        query.push(encodeURIComponent(key) + '=' + encodeURIComponent(all[key]));
      }
    }
    return path + (query.length ? '?' + query.join('&') : '');
  }

  function withHistory(params) {
    if (state.historyView) {
      if (state.historyView.checkpoint) params.checkpoint = state.historyView.checkpoint;
      else params.revision = state.historyView.revision;
    }
    return params;
  }

  function fpsRatio() {
    if (!state.snapshot) return { numerator: 30, denominator: 1 };
    return state.snapshot.frameRate;
  }
  function fpsNumber() {
    var r = fpsRatio();
    return r.numerator / r.denominator;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function timecode(frames) {
    frames = Math.max(0, Math.round(frames));
    var r = fpsRatio();
    var nominal = Math.ceil(r.numerator / r.denominator);
    var frame = frames % nominal;
    var total = Math.floor(frames / nominal);
    var sec = total % 60;
    var min = Math.floor(total / 60) % 60;
    var hour = Math.floor(total / 3600);
    return pad2(hour) + ':' + pad2(min) + ':' + pad2(sec) + ':' + pad2(frame);
  }
  function shortTimecode(frames) {
    var full = timecode(frames);
    return full.slice(3, 8) + '.' + full.slice(9);
  }
  function pxPerFrame() { return state.pixelsPerSecond / fpsNumber(); }
  function currentDuration() { return state.snapshot ? state.snapshot.duration : 0; }

  function orderedTracks(snapshot) {
    var videos = [];
    var audios = [];
    snapshot.tracks.forEach(function (track) {
      if (track.kind === 'audio') audios.push({ track: track, tag: 'A' + (audios.length + 1), index: audios.length });
      else videos.push({ track: track, tag: 'V' + (videos.length + 1), index: videos.length });
    });
    videos.reverse();
    return videos.concat(audios);
  }

  function showToast(text) {
    var node = $('toast');
    node.textContent = text;
    node.classList.add('show');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { node.classList.remove('show'); }, 3200);
  }

  function renderPresence() {
    var node = $('presence');
    var text = state.presence && state.presence.text ? state.presence.text : 'agent is idle';
    $('presence-text').textContent = text;
    if (state.presence && state.presence.active) node.classList.add('active');
    else node.classList.remove('active');
  }

  function renderProjectSelect() {
    var select = $('project-select');
    clear(select);
    if (!state.projects || state.projects.length === 0) {
      var opt = el('option', null, 'No open project');
      opt.value = '';
      select.appendChild(opt);
      return;
    }
    state.projects.forEach(function (project) {
      var option = el('option', null, project.name + '  ·  rev ' + project.revision);
      option.value = project.id;
      if (project.id === state.projectId) option.selected = true;
      select.appendChild(option);
    });
  }

  function renderActivity() {
    var feed = $('activity-feed');
    var scrollTop = feed.scrollTop;
    clear(feed);
    var visible = state.activity.filter(function (entry) {
      return entry.projectId === null || entry.projectId === undefined || entry.projectId === state.projectId;
    });
    $('activity-count').textContent = visible.length ? (visible.length + ' gesture' + (visible.length === 1 ? '' : 's')) : '';
    if (visible.length === 0) {
      feed.appendChild(el('div', 'activity-empty', 'No agent activity yet. Edits made through MCP tools appear here live.'));
      return;
    }
    for (var i = visible.length - 1; i >= 0; i--) {
      var entry = visible[i];
      var row = el('div', 'activity-entry ' + (entry.status || 'succeeded'));
      row.appendChild(el('span', 'activity-dot'));
      var body = el('div', 'activity-body');
      var line = el('div', 'activity-line');
      line.appendChild(el('span', 'activity-desc', entry.description || entry.tool));
      if (entry.revision !== null && entry.revision !== undefined) line.appendChild(el('span', 'activity-rev', 'rev ' + entry.revision));
      body.appendChild(line);
      if (entry.summary) body.appendChild(el('div', 'activity-summary', entry.summary));
      if (entry.chips && entry.chips.length) {
        var chips = el('div', 'activity-chips');
        entry.chips.forEach(function (chip) {
          var pill = el('span', 'chip-pill');
          pill.appendChild(el('span', 'chip-label', chip.label));
          if (chip.before !== null && chip.before !== undefined && chip.before !== '') pill.appendChild(el('span', 'chip-before', chip.before));
          if (chip.before !== null && chip.before !== undefined && chip.after !== null && chip.after !== undefined) pill.appendChild(el('span', 'chip-arrow', '→'));
          if (chip.after !== null && chip.after !== undefined && chip.after !== '') pill.appendChild(el('span', 'chip-after', chip.after));
          chips.appendChild(pill);
        });
        body.appendChild(chips);
      }
      if (entry.error) body.appendChild(el('div', 'activity-summary', 'Error: ' + entry.error));
      if (entry.revision !== null && entry.revision !== undefined && entry.revision > 0 && (entry.projectId === null || entry.projectId === undefined || entry.projectId === state.projectId)) {
        var ghostActive = state.ghost && state.ghost.entryId === entry.id;
        var prevBtn = el('button', 'tiny-btn see-prev-btn' + (ghostActive ? ' active' : ''), ghostActive ? 'Hide previous' : 'See previous');
        prevBtn.type = 'button';
        prevBtn.title = 'Overlay rev ' + (entry.revision - 1) + ' as a ghost';
        prevBtn.setAttribute('data-see-prev', String(entry.revision));
        prevBtn.setAttribute('data-entry-id', entry.id);
        body.appendChild(prevBtn);
      }
      row.appendChild(body);
      feed.appendChild(row);
    }
    feed.scrollTop = scrollTop;
  }

  function renderChat() {
    var box = $('chat-messages');
    var nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    clear(box);
    if (state.chat.length === 0) {
      box.appendChild(el('div', 'chat-empty', 'Send a message to the agent. It receives it on its next studio_wait and replies with studio_say.'));
      return;
    }
    state.chat.forEach(function (message) {
      var bubble = el('div', 'chat-msg ' + (message.role === 'user' ? 'user' : 'agent'));
      if (message.target) {
        var targetText = message.target.kind === 'clip'
          ? (message.target.label || 'clip') + (message.target.timecode ? ' @ ' + message.target.timecode : '')
          : 'frame ' + message.target.frame + (message.target.timecode ? ' · ' + message.target.timecode : '');
        bubble.appendChild(el('span', 'chat-msg-target', targetText));
      }
      bubble.appendChild(el('span', 'chat-text', message.text));
      var stamp = '';
      try {
        var d = new Date(message.createdAt);
        stamp = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
      } catch (e) { stamp = ''; }
      bubble.appendChild(el('span', 'chat-msg-meta', (message.role === 'user' ? 'you' : 'agent') + (stamp ? ' · ' + stamp : '')));
      box.appendChild(bubble);
    });
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }

  function formatDuration(seconds) {
    if (seconds === null || seconds === undefined || !isFinite(seconds)) return '–';
    var s = Math.max(0, Math.round(seconds));
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60);
    return m + 'm ' + (s % 60) + 's';
  }

  function etaFor(job) {
    if (job.status !== 'running') return null;
    var p = job.progress || 0;
    if (p < 0.02) return null;
    var start = Date.parse(job.createdAt);
    var now = Date.now();
    if (!isFinite(start) || now <= start) return null;
    var elapsed = (now - start) / 1000;
    return Math.max(1, (elapsed * (1 - p)) / p);
  }

  function renderVerifyBlock(container, job) {
    var result = state.jobVerify[job.id];
    if (!result) return;
    var box = el('div', 'job-verify');
    if (result.loading) {
      box.appendChild(el('span', 'panel-meta', 'Running verification checks…'));
      container.appendChild(box);
      return;
    }
    if (result.error) {
      box.appendChild(el('span', 'job-verify-invalid', 'Verification failed: ' + result.error));
      container.appendChild(box);
      return;
    }
    box.appendChild(el('span', result.valid ? 'job-verify-valid' : 'job-verify-invalid', result.valid ? '✓ Output verified' : '✕ Verification found issues'));
    var metrics = result.metrics || {};
    var dl = el('dl', 'job-metrics');
    var addRow = function (label, value) {
      dl.appendChild(el('dt', null, label));
      dl.appendChild(el('dd', null, value));
    };
    addRow('duration', metrics.durationSeconds === null || metrics.durationSeconds === undefined ? '–' : Number(metrics.durationSeconds).toFixed(2) + ' s');
    addRow('frames', metrics.videoFrames === null || metrics.videoFrames === undefined ? '–' : String(metrics.videoFrames));
    addRow('streams', result.diagnostics && result.diagnostics.some(function (d) { return d.code.indexOf('MISSING') >= 0; }) ? 'incomplete' : 'video + audio');
    addRow('A/V sync', metrics.audioVideoSyncOffsetSeconds === null || metrics.audioVideoSyncOffsetSeconds === undefined ? '–' : (Number(metrics.audioVideoSyncOffsetSeconds).toFixed(3) + ' s'));
    addRow('loudness', metrics.loudnessLufs === null || metrics.loudnessLufs === undefined ? '–' : (Number(metrics.loudnessLufs).toFixed(1) + ' LUFS'));
    addRow('clipping', metrics.maxVolumeDb === null || metrics.maxVolumeDb === undefined ? '–' : (Number(metrics.maxVolumeDb).toFixed(1) + ' dB max'));
    addRow('black', (metrics.blackSegments || 0) + ' segment' + ((metrics.blackSegments || 0) === 1 ? '' : 's'));
    addRow('freeze', (metrics.freezeSegments || 0) + ' segment' + ((metrics.freezeSegments || 0) === 1 ? '' : 's'));
    box.appendChild(dl);
    if (result.diagnostics && result.diagnostics.length) {
      var list = el('ul', 'job-diagnostics');
      result.diagnostics.forEach(function (diag) {
        var item = el('li', diag.severity === 'error' ? 'error' : '', String(diag.code || '') + ': ' + String(diag.message || ''));
        list.appendChild(item);
      });
      box.appendChild(list);
    }
    container.appendChild(box);
  }

  function renderJobs() {
    var bar = $('jobs-bar');
    clear(bar);
    var allJobs = state.jobs || [];
    var jobs = allJobs.filter(function (job) {
      return job.projectId === null || job.projectId === undefined || job.projectId === state.projectId;
    });
    if (!jobs.length) {
      bar.appendChild(el('span', null, 'Job queue: idle'));
    } else {
      jobs.slice(-6).forEach(function (job) {
        var percent = job.status === 'running' || job.status === 'succeeded' ? Math.round((job.progress || 0) * 100) : 0;
        var text = job.kind + ' · ' + job.status + (job.status === 'running' ? ' ' + percent + '%' : '');
        bar.appendChild(el('span', 'job-chip ' + job.status, text));
      });
    }
    var list = $('jobs-list');
    clear(list);
    $('jobs-count').textContent = jobs.length ? (jobs.length + ' job' + (jobs.length === 1 ? '' : 's')) : '';
    if (!jobs.length) {
      list.appendChild(el('div', 'jobs-empty', 'No render or preview jobs yet. Exports and previews submitted through MCP appear here live.'));
      return;
    }
    jobs.slice().reverse().forEach(function (job) {
      var row = el('div', 'job-row ' + job.status);
      var head = el('div', 'job-row-head');
      head.appendChild(el('span', 'job-name', job.outputName || job.id.slice(0, 8)));
      head.appendChild(el('span', 'job-kind', job.kind));
      head.appendChild(el('span', 'job-state ' + job.status, job.status));
      row.appendChild(head);
      var percent = Math.round(Math.max(0, Math.min(1, job.progress || 0)) * 100);
      var progress = el('div', 'job-progress');
      var fill = el('div', 'job-progress-fill');
      fill.style.width = (job.status === 'succeeded' ? 100 : percent) + '%';
      progress.appendChild(fill);
      row.appendChild(progress);
      var meta = el('div', 'job-row-meta');
      meta.appendChild(el('span', null, percent + '%'));
      var eta = etaFor(job);
      if (eta !== null) meta.appendChild(el('span', null, 'ETA ' + formatDuration(eta)));
      if (job.status === 'failed' && job.error) meta.appendChild(el('span', null, job.error));
      row.appendChild(meta);
      if (job.status === 'succeeded') {
        var actions = el('div', 'job-actions');
        var open = el('a', 'tiny-btn', 'Open output');
        open.href = api('/api/job/output', { projectId: state.projectId, jobId: job.id });
        open.target = '_blank';
        open.rel = 'noopener';
        actions.appendChild(open);
        if (job.verify) {
          var verifyBtn = el('button', 'tiny-btn', state.jobVerify[job.id] ? 'Re-verify' : 'Verify');
          verifyBtn.type = 'button';
          verifyBtn.setAttribute('data-verify-job', job.id);
          actions.appendChild(verifyBtn);
        }
        row.appendChild(actions);
        renderVerifyBlock(row, job);
      }
      list.appendChild(row);
    });
  }

  function requestVerify(jobId) {
    state.jobVerify[jobId] = { loading: true };
    renderJobs();
    fetch(api('/api/job/verify', { projectId: state.projectId, jobId: jobId }))
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (result) {
        if (result.ok && result.body && result.body.ok) {
          state.jobVerify[jobId] = {
            valid: !!result.body.valid,
            diagnostics: result.body.diagnostics || [],
            metrics: result.body.metrics || {}
          };
        } else {
          state.jobVerify[jobId] = { error: (result.body && result.body.error && result.body.error.message) || 'HTTP error' };
        }
        renderJobs();
      })
      .catch(function (error) {
        state.jobVerify[jobId] = { error: error && error.message ? error.message : 'Network error' };
        renderJobs();
      });
  }

  function updateTransport() {
    $('timecode').textContent = timecode(state.playhead);
    var inText = state.inPoint === null ? '–' : timecode(state.inPoint);
    var outText = state.outPoint === null ? '–' : timecode(state.outPoint);
    $('range-label').textContent = 'in ' + inText + ' · out ' + outText;
    var setIn = $('btn-set-in');
    var setOut = $('btn-set-out');
    if (state.inPoint === Math.round(state.playhead)) setIn.classList.add('active'); else setIn.classList.remove('active');
    if (state.outPoint === Math.round(state.playhead)) setOut.classList.add('active'); else setOut.classList.remove('active');
    if (state.snapshot) {
      var clips = 0;
      state.snapshot.tracks.forEach(function (track) { clips += track.clips.length; });
      var fps = fpsRatio();
      $('timeline-status').textContent = state.snapshot.tracks.length + ' tracks · ' + clips + ' clips · ' + timecode(state.snapshot.duration) + ' · ' + fps.numerator + '/' + fps.denominator + ' fps';
    } else {
      $('timeline-status').textContent = '';
    }
    var meta = '';
    if (state.snapshot) {
      meta = state.snapshot.width + '×' + state.snapshot.height + ' · ' + fpsNumber().toFixed(2).replace(/\\.00$/, '') + ' fps · rev ' + state.snapshot.revision;
    }
    $('monitor-meta').textContent = meta;
    $('rev').textContent = state.snapshot ? String(state.snapshot.revision) : '–';
    updatePlayheadDom(false);
  }

  function updateFollowButton() {
    var button = $('btn-follow');
    if (state.followAgent) button.classList.add('active'); else button.classList.remove('active');
  }

  function updatePlayheadDom(ensureVisible) {
    var x = state.playhead * pxPerFrame();
    $('playhead').style.left = x + 'px';
    $('timecode').textContent = timecode(state.playhead);
    if (ensureVisible) {
      var viewport = $('timeline-viewport');
      var margin = 80;
      if (x < viewport.scrollLeft + margin) viewport.scrollLeft = Math.max(0, x - margin);
      else if (x > viewport.scrollLeft + viewport.clientWidth - margin) viewport.scrollLeft = x - viewport.clientWidth + margin;
    }
  }

  function showPlaceholder(text) {
    var placeholder = $('monitor-placeholder');
    placeholder.textContent = text;
    placeholder.hidden = false;
    $('monitor-badge').hidden = true;
  }

  function clearMonitor(text) {
    if (state.stillAbort) { state.stillAbort.abort(); state.stillAbort = null; }
    if (state.stillUrl) { URL.revokeObjectURL(state.stillUrl); state.stillUrl = null; }
    var img = $('monitor-image');
    img.removeAttribute('src');
    img.hidden = true;
    showPlaceholder(text || 'No project open');
  }

  function scheduleStill(delay) {
    if (state.stillTimer) clearTimeout(state.stillTimer);
    state.stillTimer = setTimeout(function () { state.stillTimer = null; requestStill(); }, delay === undefined ? 140 : delay);
  }

  function requestStill() {
    if (!state.snapshot) { clearMonitor('No project open'); return; }
    if (state.playing) return;
    if (state.preview && state.preview.melt === false) {
      showPlaceholder('Preview unavailable: install Kdenlive/MLT (melt) or set MELT_PATH');
      return;
    }
    if (!state.snapshot.duration) {
      showPlaceholder('Timeline is empty — add a clip to see the monitor');
      return;
    }
    var frame = Math.max(0, Math.min(state.snapshot.duration - 1, Math.round(state.playhead)));
    if (state.stillAbort) state.stillAbort.abort();
    var controller = new AbortController();
    state.stillAbort = controller;
    var seq = ++state.stillSeq;
    var stillTimedOut = false;
    var guard = setTimeout(function () { stillTimedOut = true; controller.abort(); }, 20000);
    var stillParams = { projectId: state.projectId, frame: frame, width: 960 };
    if (state.historyView) {
      if (state.historyView.checkpoint) stillParams.checkpoint = state.historyView.checkpoint;
      else stillParams.revision = state.historyView.revision;
    }
    var url = api('/api/preview/still', stillParams);
    fetch(url, { signal: controller.signal })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        var hit = response.headers.get('x-preview-cache') === 'hit';
        return response.blob().then(function (blob) { return { blob: blob, hit: hit }; });
      })
      .then(function (result) {
        clearTimeout(guard);
        if (seq !== state.stillSeq) return;
        if (state.stillUrl) URL.revokeObjectURL(state.stillUrl);
        state.stillUrl = URL.createObjectURL(result.blob);
        var img = $('monitor-image');
        img.src = state.stillUrl;
        img.hidden = false;
        $('monitor-placeholder').hidden = true;
        $('monitor-badge').hidden = !result.hit;
      })
      .catch(function (error) {
        clearTimeout(guard);
        if (seq !== state.stillSeq) return;
        if (stillTimedOut) { showPlaceholder('Preview timed out — it will retry on the next scrub.'); return; }
        if (error && error.name === 'AbortError') return;
        var status = error && error.message ? error.message : '';
        if (status === 'HTTP 503') showPlaceholder('Melt is busy rendering a job — preview will resume on the next scrub.');
        else showPlaceholder('Preview unavailable (install Kdenlive/MLT or set MELT_PATH)');
      });
  }

  function applyMuteState() {
    var muted = !!state.previewMuted;
    var video = $('monitor-video');
    video.muted = muted;
    var button = $('btn-mute');
    if (!button) return;
    button.textContent = muted ? 'Muted' : 'Sound';
    button.classList.toggle('active', !muted);
    button.title = muted ? 'Preview audio: muted (click for sound)' : 'Preview audio: on (click to mute)';
  }

  function stopVideoElement() {
    var video = $('monitor-video');
    try { video.pause(); } catch (e) {}
    video.onended = null;
    video.ontimeupdate = null;
    video.onerror = null;
    video.removeAttribute('src');
    try { video.load(); } catch (e) {}
    if (state.videoUrl) { URL.revokeObjectURL(state.videoUrl); state.videoUrl = null; }
  }

  function cancelRangePreview() {
    if (state.rangeAbort) { state.rangeAbort.abort(); state.rangeAbort = null; }
    stopVideoElement();
    state.playToken += 1;
    state.playing = false;
    state.chunks = [];
    state.chunkIndex = 0;
    state.nextChunkPromise = null;
    state.nextChunkFor = null;
    var video = $('monitor-video');
    video.hidden = true;
    $('monitor-image').hidden = false;
    $('btn-play').textContent = '\\u25B6';
    $('btn-play').title = 'Play from playhead';
    updateTransport();
  }

  function stopPlayback(refreshStill) {
    cancelRangePreview();
    if (state.snapshot) {
      var max = Math.max(0, state.snapshot.duration);
      state.playhead = Math.max(0, Math.min(max, state.playhead));
      updatePlayheadDom(false);
    }
    if (refreshStill) scheduleStill(0);
  }

  function transitionsForPlayback() {
    if (!state.snapshot || !state.snapshot.transitions) return [];
    return state.snapshot.transitions.filter(function (tr) {
      return tr && isFinite(tr.start) && isFinite(tr.duration) && tr.duration > 0;
    }).slice().sort(function (a, b) { return a.start - b.start; });
  }

  function planPlayChunks() {
    if (!state.snapshot || !state.snapshot.duration) return [];
    var fps = fpsNumber();
    var duration = state.snapshot.duration;
    var start = Math.max(0, Math.round(state.playhead));
    if (start >= duration) start = 0;
    if (state.inPoint !== null && start < state.inPoint) start = state.inPoint;
    var limitEnd = duration;
    var explicitOut = false;
    if (state.outPoint !== null && state.outPoint > start) {
      limitEnd = Math.min(duration, state.outPoint);
      explicitOut = true;
    }
    if (limitEnd <= start) {
      start = Math.min(Math.max(0, duration - 1), Math.max(0, start));
      limitEnd = duration;
      explicitOut = false;
    }
    if (limitEnd <= start) return [];
    var chunkFrames = Math.max(1, Math.round(fps * 4));
    var maxRange = 1800;
    var transitions = transitionsForPlayback();
    var chunks = [];
    var cursor = start;
    var guard = 0;
    while (cursor < limitEnd && guard < 400) {
      guard += 1;
      var end = Math.min(limitEnd, cursor + chunkFrames);
      for (var i = 0; i < transitions.length; i++) {
        var trStart = transitions[i].start;
        var trEnd = trStart + transitions[i].duration;
        if (trStart < end && trEnd > end) {
          var extended = explicitOut ? Math.min(limitEnd, trEnd) : Math.min(duration, trEnd);
          if (extended > end) end = Math.min(cursor + maxRange, extended);
        }
      }
      if (limitEnd - end > 0 && limitEnd - end < Math.max(2, Math.round(fps * 0.4))) {
        end = Math.min(cursor + maxRange, limitEnd);
      }
      if (end <= cursor) end = Math.min(limitEnd, cursor + Math.max(1, chunkFrames));
      chunks.push({ start: cursor, end: end });
      cursor = end;
    }
    if (cursor < limitEnd) showToast('Preview playback is limited to the first ' + chunks.length + ' segments');
    return chunks;
  }

  function fetchChunk(chunk) {
    var controller = new AbortController();
    state.rangeAbort = controller;
    var timedOut = false;
    var guard = setTimeout(function () { timedOut = true; controller.abort(); }, 45000);
    var quality = $('quality-select').value;
    var rangeParams = { projectId: state.projectId, start: chunk.start, end: chunk.end, quality: quality };
    if (state.historyView) {
      if (state.historyView.checkpoint) rangeParams.checkpoint = state.historyView.checkpoint;
      else rangeParams.revision = state.historyView.revision;
    }
    var url = api('/api/preview/range', rangeParams);
    return fetch(url, { signal: controller.signal })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        var hit = response.headers.get('x-preview-cache') === 'hit';
        return response.blob().then(function (blob) { return { blob: blob, hit: hit }; });
      })
      .then(function (result) {
        clearTimeout(guard);
        if (state.rangeAbort === controller) state.rangeAbort = null;
        return result;
      }, function (error) {
        clearTimeout(guard);
        if (state.rangeAbort === controller) state.rangeAbort = null;
        if (timedOut) throw new Error('timeout');
        throw error;
      });
  }

  function prefetchNextChunk() {
    var nextIndex = state.chunkIndex + 1;
    if (nextIndex >= state.chunks.length) return null;
    if (state.nextChunkPromise && state.nextChunkFor === nextIndex) return state.nextChunkPromise;
    state.nextChunkFor = nextIndex;
    var promise = fetchChunk(state.chunks[nextIndex]);
    state.nextChunkPromise = promise;
    promise.catch(function () {});
    return promise;
  }

  function handlePlayError(error) {
    var status = error && error.message ? error.message : '';
    var message = status === 'timeout'
      ? 'Preview segment timed out — try 480p or a shorter range'
      : status === 'HTTP 503'
        ? 'Melt is busy rendering a job — try play again shortly'
        : 'Range preview failed — check that Kdenlive/MLT is installed';
    stopPlayback(false);
    showToast(message);
    showPlaceholder(message);
  }

  function playChunkResult(result, token) {
    if (state.playToken !== token || !state.playing) return;
    var video = $('monitor-video');
    var chunk = state.chunks[state.chunkIndex];
    if (!chunk) { stopPlayback(true); return; }
    if (state.videoUrl) URL.revokeObjectURL(state.videoUrl);
    state.videoUrl = URL.createObjectURL(result.blob);
    state.rangeStart = chunk.start;
    state.rangeEnd = chunk.end;
    video.src = state.videoUrl;
    video.hidden = false;
    $('monitor-image').hidden = true;
    $('monitor-placeholder').hidden = true;
    $('monitor-badge').hidden = !result.hit;
    $('monitor-badge').textContent = result.hit ? 'cached' : 'rendered';
    video.muted = !!state.previewMuted;
    video.ontimeupdate = function () {
      if (state.playToken !== token) return;
      var max = state.playDurationLimit || (state.snapshot ? state.snapshot.duration : chunk.end);
      state.playhead = Math.max(0, Math.min(max, state.rangeStart + video.currentTime * state.playFps));
      updatePlayheadDom(true);
    };
    video.onended = function () {
      if (state.playToken !== token) return;
      advancePlayback(token);
    };
    video.onerror = function () {
      if (state.playToken !== token) return;
      handlePlayError(new Error('video'));
    };
    try { video.currentTime = 0; } catch (e) {}
    var playPromise = video.play();
    if (playPromise && playPromise.catch) {
      playPromise.catch(function (error) {
        if (state.playToken !== token) return;
        if (error && error.name === 'NotAllowedError' && !video.muted) {
          state.previewMuted = true;
          layout.muted = true;
          saveLayout();
          applyMuteState();
          var retry = video.play();
          if (retry && retry.catch) retry.catch(function () { if (state.playToken === token) stopPlayback(true); });
          return;
        }
        stopPlayback(true);
      });
    }
    prefetchNextChunk();
    updateTransport();
  }

  function advancePlayback(token) {
    if (state.playToken !== token || !state.playing) return;
    var nextIndex = state.chunkIndex + 1;
    if (nextIndex >= state.chunks.length) {
      var last = state.chunks[state.chunks.length - 1];
      if (last) state.playhead = Math.max(0, Math.min(state.playDurationLimit || last.end, last.end));
      stopPlayback(true);
      return;
    }
    var pending = state.nextChunkPromise;
    if (!pending) pending = prefetchNextChunk();
    if (!pending) { stopPlayback(true); return; }
    var prepTimer = setTimeout(function () {
      if (state.playToken === token && state.playing) showPlaceholder('Preparing next segment…');
    }, 180);
    pending.then(function (result) {
      clearTimeout(prepTimer);
      if (state.playToken !== token || !state.playing) return;
      state.chunkIndex = nextIndex;
      state.nextChunkPromise = null;
      state.nextChunkFor = null;
      playChunkResult(result, token);
    }).catch(function (error) {
      clearTimeout(prepTimer);
      if (state.playToken !== token) return;
      if (error && error.name === 'AbortError') return;
      handlePlayError(error);
    });
  }

  function togglePlay() {
    if (state.playing) { stopPlayback(true); return; }
    if (!state.snapshot || !state.snapshot.duration) return;
    if (state.preview && state.preview.melt === false) { showToast('Range preview unavailable: Melt is not installed'); return; }
    var chunks = planPlayChunks();
    if (!chunks.length) return;
    cancelRangePreview();
    if (state.stillAbort) { state.stillAbort.abort(); state.stillAbort = null; }
    state.chunks = chunks;
    state.chunkIndex = 0;
    state.nextChunkPromise = null;
    state.nextChunkFor = null;
    state.playFps = fpsNumber();
    state.playDurationLimit = state.snapshot.duration;
    state.rangeStart = chunks[0].start;
    state.rangeEnd = chunks[chunks.length - 1].end;
    state.playing = true;
    state.playToken += 1;
    var token = state.playToken;
    $('btn-play').textContent = '\\u23F8';
    $('btn-play').title = 'Pause preview';
    applyMuteState();
    $('monitor-image').hidden = true;
    showPlaceholder('Preparing preview…');
    fetchChunk(chunks[0]).then(function (result) {
      if (state.playToken !== token || !state.playing) return;
      playChunkResult(result, token);
    }).catch(function (error) {
      if (state.playToken !== token) return;
      if (error && error.name === 'AbortError') return;
      handlePlayError(error);
    });
  }

  function setPlayhead(frame, userInitiated) {
    if (!state.snapshot) return;
    if (userInitiated && state.playing) stopPlayback(false);
    var max = Math.max(0, state.snapshot.duration);
    var clamped = Math.max(0, Math.min(max, Math.round(frame)));
    state.playhead = clamped;
    if (userInitiated) {
      state.followAgent = false;
      updateFollowButton();
    }
    updatePlayheadDom(true);
    $('timecode').textContent = timecode(state.playhead);
    scheduleStill(120);
  }

  function renderRuler(totalFrames, ppm) {
    var ruler = $('ruler');
    clear(ruler);
    var fps = fpsNumber();
    var pps = state.pixelsPerSecond;
    var candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
    var major = candidates[candidates.length - 1];
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i] * pps >= 76) { major = candidates[i]; break; }
    }
    var totalSeconds = totalFrames / fps;
    var fade = major / 5;
    for (var s = 0; s <= totalSeconds + 0.001; s += fade) {
      var x = s * pps;
      var isMajor = Math.abs(s / major - Math.round(s / major)) < 0.0001;
      var tick = el('div', 'ruler-tick ' + (isMajor ? 'major' : 'minor'));
      tick.style.left = x + 'px';
      if (isMajor) tick.appendChild(el('span', null, timecode(s * fps)));
      ruler.appendChild(tick);
    }
  }

  function renderHeads(ordered, hasSubtitles) {
    var heads = $('timeline-heads');
    clear(heads);
    var rulerSpacer = el('div', 'head-spacer ruler-spacer');
    heads.appendChild(rulerSpacer);
    if (hasSubtitles) heads.appendChild(el('div', 'head-spacer subtitle-spacer'));
    ordered.forEach(function (entry) {
      var track = entry.track;
      var head = el('div', 'track-head ' + track.kind);
      head.appendChild(el('span', 'track-tag ' + track.kind, entry.tag));
      head.appendChild(el('span', 'track-name', track.name));
      var icons = el('div', 'track-icons');
      var mute = el('span', track.muted || track.hidden ? 'on' : '');
      mute.innerHTML = track.kind === 'audio' ? ICONS.speaker : ICONS.eye;
      mute.title = track.muted ? 'Muted' : (track.hidden ? 'Hidden' : 'Visible');
      icons.appendChild(mute);
      var lock = el('span', track.locked ? 'on' : '');
      lock.innerHTML = ICONS.lock;
      lock.title = track.locked ? 'Locked' : 'Unlocked';
      icons.appendChild(lock);
      head.appendChild(icons);
      heads.appendChild(head);
    });
  }

  function renderSubtitles(snapshot, ppm, hasSubtitles) {
    var row = $('subtitle-row');
    clear(row);
    if (!hasSubtitles) return;
    snapshot.captions.forEach(function (caption) {
      var item = el('div', 'subtitle-item', caption.text);
      item.style.left = (caption.start * ppm) + 'px';
      item.style.width = Math.max(2, (caption.end - caption.start) * ppm) + 'px';
      row.appendChild(item);
    });
    snapshot.texts.forEach(function (text) {
      var item = el('div', 'subtitle-item text', text.text);
      item.style.left = (text.start * ppm) + 'px';
      item.style.width = Math.max(2, (text.end - text.start) * ppm) + 'px';
      row.appendChild(item);
    });
  }

  function renderMarkers(snapshot, ppm, hasSubtitles) {
    var layer = $('markers-layer');
    clear(layer);
    var top = 26 + (hasSubtitles ? 20 : 0);
    snapshot.markers.forEach(function (marker) {
      var x = marker.frame * ppm;
      var line = el('div', 'marker-line');
      line.style.left = x + 'px';
      layer.appendChild(line);
      var flag = el('div', 'marker-flag', marker.label);
      flag.style.left = x + 'px';
      flag.style.top = top + 'px';
      flag.style.backgroundColor = marker.color;
      layer.appendChild(flag);
    });
  }

  function renderTracks(snapshot, ordered, ppm, diff) {
    var tracksBox = $('tracks');
    var orderKey = ordered.map(function (entry) { return entry.track.id; }).join('|');
    if (state.laneOrder.join('|') !== orderKey) {
      clear(tracksBox);
      state.laneEls = {};
      state.laneOrder = ordered.map(function (entry) { return entry.track.id; });
    }
    var liveIds = {};
    ordered.forEach(function (entry) {
      var track = entry.track;
      var lane = state.laneEls[track.id];
      if (!lane) {
        lane = el('div', 'track-lane');
        lane.dataset.trackId = track.id;
        state.laneEls[track.id] = lane;
        tracksBox.appendChild(lane);
      } else if (lane.parentNode !== tracksBox) {
        tracksBox.appendChild(lane);
      }
      lane.className = 'track-lane ' + track.kind + (track.locked ? ' locked' : '');
      lane.style.height = '50px';
      var oldMixes = lane.querySelectorAll('.transition-mix');
      for (var m = 0; m < oldMixes.length; m++) oldMixes[m].parentNode.removeChild(oldMixes[m]);
      snapshot.transitions.filter(function (tr) { return tr.trackId === track.id; }).forEach(function (tr) {
        var mix = el('div', 'transition-mix');
        mix.style.left = (tr.start * ppm) + 'px';
        mix.style.width = Math.max(4, tr.duration * ppm) + 'px';
        mix.title = 'Transition: ' + tr.service;
        lane.appendChild(mix);
      });
      track.clips.forEach(function (clip) {
        liveIds[clip.id] = true;
        var node = state.clipEls[clip.id];
        var isNew = false;
        if (!node) {
          node = el('div', 'clip');
          node.appendChild(el('div', 'clip-label'));
          node.appendChild(el('div', 'clip-meta'));
          state.clipEls[clip.id] = node;
          isNew = true;
        }
        if (node.parentNode !== lane) lane.appendChild(node);
        node.dataset.clipId = clip.id;
        node.dataset.assetId = clip.assetId;
        var baseClasses = 'clip kind-' + clip.component + (clip.linkedClipIds && clip.linkedClipIds.length ? ' linked' : '');
        if (state.selection && state.selection.kind === 'clip' && state.selection.clipId === clip.id) baseClasses += ' clip-selected';
        if (state.agentEdit && !state.historyView && state.agentEdit.clipIds.indexOf(clip.id) >= 0) baseClasses += ' agent-editing';
        if (state.assetFilter) baseClasses += clip.assetId === state.assetFilter ? ' asset-hit' : ' asset-dim';
        node.className = baseClasses;
        node.style.left = (clip.start * ppm) + 'px';
        node.style.width = Math.max(3, clip.duration * ppm) + 'px';
        node.style.backgroundColor = clip.color;
        if (state.ghost) node.style.opacity = String(Math.max(0.2, state.ghost.mix));
        else node.style.opacity = '';
        var labelNode = node.querySelector('.clip-label');
        var metaNode = node.querySelector('.clip-meta');
        if (labelNode) labelNode.textContent = clip.name;
        if (metaNode) metaNode.textContent = shortTimecode(clip.duration);
        node.title = clip.name + ' · ' + timecode(clip.start) + ' → ' + timecode(clip.end) + ' · ' + clip.component;
        var classes = '';
        if (diff) {
          if (diff.addedClipIds && diff.addedClipIds.indexOf(clip.id) >= 0) classes += ' clip-new';
          if (diff.movedClipIds && diff.movedClipIds.indexOf(clip.id) >= 0) classes += ' clip-moved';
          if (diff.trimmedClipIds && diff.trimmedClipIds.indexOf(clip.id) >= 0) classes += ' clip-trimmed';
          if (diff.changedClipIds && diff.changedClipIds.indexOf(clip.id) >= 0) classes += ' clip-changed';
        }
        if (isNew && !diff) classes = '';
        if (classes) {
          void node.offsetWidth;
          node.className = node.className + classes;
        }
        if (clip.component === 'audio') ensureClipWaveform(node, clip);
      });
    });
    Object.keys(state.clipEls).forEach(function (id) {
      if (liveIds[id]) return;
      var stale = state.clipEls[id];
      delete state.clipEls[id];
      if (diff && diff.removedClipIds && diff.removedClipIds.indexOf(id) >= 0) {
        stale.className = stale.className.replace(/\\s*clip-(new|moved|trimmed|changed)/g, '') + ' clip-removed';
        (function (node) { setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 750); })(stale);
      } else if (stale.parentNode) {
        stale.parentNode.removeChild(stale);
      }
    });
  }

  function requestWaveform(assetId) {
    if (state.waveforms[assetId] || state.waveformPending[assetId]) return;
    state.waveformPending[assetId] = true;
    fetch(api('/api/waveform', withHistory({ projectId: state.projectId, assetId: assetId, points: 400 })))
      .then(function (response) { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .then(function (payload) {
        state.waveformPending[assetId] = false;
        if (payload && payload.ok && payload.waveform) {
          state.waveforms[assetId] = payload.waveform;
          Object.keys(state.clipEls).forEach(function (clipId) {
            var clip = state.clipById[clipId];
            if (clip && clip.assetId === assetId) {
              var node = state.clipEls[clipId];
              if (node && node.parentNode) ensureClipWaveform(node, clip);
            }
          });
        }
      })
      .catch(function () {
        state.waveformPending[assetId] = false;
        state.waveforms[assetId] = { peaks: [] };
      });
  }

  function ensureClipWaveform(node, clip) {
    var canvas = node.querySelector('canvas.clip-wave');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'clip-wave';
      node.appendChild(canvas);
    }
    var data = state.waveforms[clip.assetId];
    if (!data) { requestWaveform(clip.assetId); return; }
    if (!data.peaks || data.peaks.length === 0) return;
    var width = Math.max(16, Math.round(parseFloat(node.style.width) || node.clientWidth || 16));
    var height = 26;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    var asset = state.assetById ? state.assetById[clip.assetId] : null;
    var totalFrames = asset && asset.durationFrames ? asset.durationFrames : 0;
    var sourceIn = clip.sourceIn;
    var sourceOut = clip.sourceOut;
    var mid = height / 2;
    var maxPeak = 0.001;
    for (var m = 0; m < data.peaks.length; m++) if (data.peaks[m] > maxPeak) maxPeak = data.peaks[m];
    for (var x = 0; x < width; x++) {
      var frame = totalFrames > 0
        ? sourceIn + (x / width) * (sourceOut - sourceIn)
        : (x / width) * totalFrames;
      var index = totalFrames > 0
        ? Math.floor((frame / totalFrames) * data.peaks.length)
        : Math.floor((x / width) * data.peaks.length);
      if (index < 0) index = 0;
      if (index >= data.peaks.length) index = data.peaks.length - 1;
      var peak = (data.peaks[index] || 0) / maxPeak;
      var half = Math.max(1, Math.round(peak * (mid - 2)));
      ctx.fillRect(x, mid - half, 1, half * 2);
    }
  }

  function clearGhostNodes() {
    var existing = document.querySelectorAll('.ghost-clip');
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].parentNode) existing[i].parentNode.removeChild(existing[i]);
    }
  }

  function applyGhostMix() {
    if (!state.ghost) return;
    var mix = state.ghost.mix;
    Object.keys(state.clipEls).forEach(function (id) {
      var node = state.clipEls[id];
      if (node) node.style.opacity = String(Math.max(0.2, mix));
    });
    var ghosts = document.querySelectorAll('.ghost-clip');
    for (var i = 0; i < ghosts.length; i++) ghosts[i].style.opacity = String(Math.max(0.12, 1 - mix));
  }

  function renderGhost() {
    clearGhostNodes();
    var bar = $('ghost-bar');
    if (!state.ghost || state.historyView) {
      if (bar) bar.hidden = true;
      return;
    }
    var snapshot = state.ghost.snapshot;
    var ppm = pxPerFrame();
    snapshot.tracks.forEach(function (track) {
      var lane = state.laneEls[track.id];
      if (!lane) return;
      track.clips.forEach(function (clip) {
        var ghost = el('div', 'ghost-clip', clip.name);
        ghost.style.left = (clip.start * ppm) + 'px';
        ghost.style.width = Math.max(3, clip.duration * ppm) + 'px';
        ghost.style.opacity = String(Math.max(0.12, 1 - state.ghost.mix));
        ghost.title = 'Previous rev ' + state.ghost.revision + ': ' + clip.name;
        lane.appendChild(ghost);
      });
    });
    if (bar) {
      bar.hidden = false;
      $('ghost-label').textContent = 'Ghost of rev ' + state.ghost.revision + ' vs rev ' + state.snapshot.revision;
      $('ghost-slider').value = String(Math.round(state.ghost.mix * 100));
    }
  }

  function updateAgentIndicator() {
    var btn = $('offscreen-indicator');
    if (!btn) return;
    if (!state.agentEdit || state.historyView || !state.snapshot) { btn.hidden = true; return; }
    var frame = state.agentEdit.region ? state.agentEdit.region.start : null;
    var endFrame = state.agentEdit.region ? state.agentEdit.region.end : null;
    if (frame === null) {
      for (var c = 0; c < state.agentEdit.clipIds.length; c++) {
        var clip = state.clipById[state.agentEdit.clipIds[c]];
        if (clip) { frame = clip.start; endFrame = clip.end; break; }
      }
    }
    if (frame === null) { btn.hidden = true; return; }
    var ppm = pxPerFrame();
    var x = frame * ppm;
    var ex = (endFrame === null ? frame : endFrame) * ppm;
    var viewport = $('timeline-viewport');
    var left = viewport.scrollLeft;
    var right = left + viewport.clientWidth;
    if (ex < left + 24 || x > right - 24) {
      btn.hidden = false;
      var direction = x < left ? '\\u2190 ' : '';
      var arrow = x > right - 24 ? ' \\u2192' : '';
      btn.textContent = '\\u25CF agent is editing here ' + timecode(frame) + ' ' + direction + arrow;
      btn.setAttribute('data-frame', String(frame));
    } else {
      btn.hidden = true;
    }
  }

  function markAgentEdit(diff, snapshot) {
    if (!diff) return;
    var ids = [].concat(diff.addedClipIds || [], diff.movedClipIds || [], diff.trimmedClipIds || [], diff.changedClipIds || []);
    if (!ids.length && !diff.region) return;
    state.agentEdit = { revision: snapshot.revision, clipIds: ids, region: diff.region || null, at: Date.now() };
    if (state.agentEditTimer) clearTimeout(state.agentEditTimer);
    state.agentEditTimer = setTimeout(function () {
      if (!state.agentEdit) return;
      state.agentEdit = null;
      renderTimeline(null, null);
    }, 8000);
  }

  function renderTimeline(diff, previousSnapshot) {
    var canvas = $('timeline-canvas');
    var viewport = $('timeline-viewport');
    if (!state.snapshot) {
      $('timeline-heads').innerHTML = '';
      state.laneEls = {};
      state.laneOrder = [];
      state.clipEls = {};
      clear($('ruler'));
      clear($('tracks'));
      clear($('subtitle-row'));
      clear($('markers-layer'));
      canvas.style.width = '100%';
      updatePlayheadDom(false);
      var emptyIndicator = $('offscreen-indicator');
      if (emptyIndicator) emptyIndicator.hidden = true;
      return;
    }
    var snapshot = state.snapshot;
    var fps = fpsNumber();
    var ppm = pxPerFrame();
    state.clipById = {};
    var snapshotClips = [];
    snapshot.tracks.forEach(function (track) {
      track.clips.forEach(function (clip) {
        state.clipById[clip.id] = clip;
        snapshotClips.push(clip);
      });
    });
    state.assetById = {};
    (snapshot.assets || []).forEach(function (asset) { state.assetById[asset.id] = asset; });
    var totalFrames = Math.max(snapshot.duration + Math.round(fps * 5), Math.round(fps * 10));
    var width = Math.max(Math.round(totalFrames * ppm), viewport.clientWidth - 4, 240);
    canvas.style.width = width + 'px';
    var ordered = orderedTracks(snapshot);
    var hasSubtitles = snapshot.captions.length > 0 || snapshot.texts.length > 0;
    renderRuler(totalFrames, ppm);
    renderHeads(ordered, hasSubtitles);
    renderSubtitles(snapshot, ppm, hasSubtitles);
    renderTracks(snapshot, ordered, ppm, diff);
    renderMarkers(snapshot, ppm, hasSubtitles);
    renderGhost();
    updatePlayheadDom(false);
    if (state.followAgent) updatePlayheadDom(true);
    updateAgentIndicator();
  }

  function updateMonitorMeta() {
    if (!state.snapshot) {
      $('monitor-meta').textContent = '';
      return;
    }
    var fps = fpsRatio();
    $('monitor-meta').textContent = state.snapshot.width + '×' + state.snapshot.height + ' · ' + fps.numerator + '/' + fps.denominator + ' fps · ' + timecode(state.snapshot.duration);
    $('rev').textContent = String(state.snapshot.revision);
  }

  function renderAllPanels() {
    renderPresence();
    renderActivity();
    renderChat();
    renderJobs();
    renderBin();
    if (!state.inspector || state.inspectorClipId === null || state.inspectorClipId === undefined) renderInspector();
    renderHistoryBar();
    updateTransport();
    updateMonitorMeta();
  }

  function updateTargetChip() {
    var chip = $('chat-target-chip');
    if (!chip) return;
    if (!state.selection) {
      chip.hidden = true;
      return;
    }
    var sel = state.selection;
    var label = sel.kind === 'clip'
      ? sel.label + ' @ ' + sel.timecode
      : 'frame ' + sel.frame + ' · ' + sel.timecode;
    $('chat-target-label').textContent = label;
    chip.hidden = false;
  }

  function clearSelection() {
    state.selection = null;
    state.inspectorClipId = null;
    state.inspector = null;
    updateTargetChip();
    renderInspector();
    if (state.snapshot) renderTimeline(null, null);
  }

  function selectClip(clipId) {
    var clip = state.clipById[clipId];
    if (!clip) return;
    var playhead = Math.round(state.playhead);
    var frame = playhead >= clip.start && playhead < clip.end ? playhead : clip.start;
    if (frame !== state.playhead) {
      state.playhead = frame;
      updatePlayheadDom(false);
      scheduleStill(120);
    }
    state.selection = { kind: 'clip', clipId: clipId, label: clip.name, frame: frame, timecode: timecode(frame) };
    updateTargetChip();
    state.inspectorClipId = clipId;
    renderInspector();
    if (state.snapshot) renderTimeline(null, null);
    fetchInspector(clipId);
  }

  function selectFrame(frame) {
    var clamped = Math.max(0, Math.round(frame));
    state.selection = { kind: 'frame', clipId: null, label: 'frame ' + clamped, frame: clamped, timecode: timecode(clamped) };
    updateTargetChip();
  }

  function fetchInspector(clipId) {
    state.inspector = { loading: true, clipId: clipId };
    renderInspector();
    fetch(api('/api/inspector', withHistory({ projectId: state.projectId, clipId: clipId })))
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (result) {
        if (!state.selection || state.selection.clipId !== clipId) return;
        if (result.ok && result.body && result.body.ok) {
          state.inspector = result.body.detail;
        } else {
          state.inspector = { error: (result.body && result.body.error && result.body.error.message) || 'Inspector unavailable', clipId: clipId };
        }
        renderInspector();
      })
      .catch(function () {
        if (!state.selection || state.selection.clipId !== clipId) return;
        state.inspector = { error: 'Inspector unavailable', clipId: clipId };
        renderInspector();
      });
  }

  function addInspRows(parent, rows) {
    var dl = el('dl', 'insp-rows');
    rows.forEach(function (row) {
      dl.appendChild(el('dt', null, row[0]));
      dl.appendChild(el('dd', null, row[1]));
    });
    parent.appendChild(dl);
  }

  function keyframeCurveSvg(list, durationFrames) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 220 64');
    svg.setAttribute('preserveAspectRatio', 'none');
    if (!list || !list.length) return svg;
    var maxFrame = 1;
    list.forEach(function (k) { if (k.frame > maxFrame) maxFrame = k.frame; });
    if (durationFrames && durationFrames > maxFrame) maxFrame = durationFrames;
    var numeric = true;
    list.forEach(function (k) { if (typeof k.value !== 'number') numeric = false; });
    var xFor = function (frame) { return 6 + (frame / maxFrame) * 208; };
    if (numeric) {
      var min = Infinity;
      var max = -Infinity;
      list.forEach(function (k) {
        if (k.value < min) min = k.value;
        if (k.value > max) max = k.value;
      });
      if (min === max) { min -= 1; max += 1; }
      var yFor = function (value) { return 56 - ((value - min) / (max - min)) * 48; };
      var points = list.map(function (k) { return xFor(k.frame).toFixed(1) + ',' + yFor(k.value).toFixed(1); }).join(' ');
      var line = document.createElementNS(ns, 'polyline');
      line.setAttribute('points', points);
      svg.appendChild(line);
      list.forEach(function (k) {
        var dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(xFor(k.frame)));
        dot.setAttribute('cy', String(yFor(k.value)));
        dot.setAttribute('r', '2.2');
        svg.appendChild(dot);
      });
      var minLabel = document.createElementNS(ns, 'text');
      minLabel.setAttribute('x', '3');
      minLabel.setAttribute('y', '62');
      minLabel.textContent = String(Number(min.toFixed(2)));
      svg.appendChild(minLabel);
      var maxLabel = document.createElementNS(ns, 'text');
      maxLabel.setAttribute('x', '3');
      maxLabel.setAttribute('y', '10');
      maxLabel.textContent = String(Number(max.toFixed(2)));
      svg.appendChild(maxLabel);
    } else {
      var baseline = document.createElementNS(ns, 'path');
      baseline.setAttribute('class', 'kf-marker');
      baseline.setAttribute('d', 'M6 32 H214');
      svg.appendChild(baseline);
      list.forEach(function (k, index) {
        var dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', String(xFor(k.frame)));
        dot.setAttribute('cy', '32');
        dot.setAttribute('r', '2.6');
        svg.appendChild(dot);
        var text = document.createElementNS(ns, 'text');
        text.setAttribute('x', String(Math.min(170, xFor(k.frame) + 3)));
        text.setAttribute('y', String(index % 2 === 0 ? 24 : 44));
        text.textContent = String(k.value);
        svg.appendChild(text);
      });
    }
    return svg;
  }

  function addKeyframeTracks(parent, label, record, durationFrames) {
    var names = Object.keys(record || {});
    if (!names.length) return;
    var section = el('div', 'insp-section');
    section.appendChild(el('div', 'insp-title', label));
    names.forEach(function (name) {
      var list = record[name] || [];
      var wrap = el('div', 'insp-kf');
      wrap.appendChild(el('div', 'insp-kf-name', name + ' · ' + list.length + ' keyframe' + (list.length === 1 ? '' : 's')));
      wrap.appendChild(keyframeCurveSvg(list, durationFrames));
      section.appendChild(wrap);
    });
    parent.appendChild(section);
  }

  function renderInspector() {
    var body = $('inspector-body');
    if (!body) return;
    clear(body);
    var meta = $('inspector-meta');
    if (!state.selection || state.selection.kind !== 'clip') {
      meta.textContent = '';
      body.appendChild(el('div', 'inspector-empty', 'Select a clip on the timeline to inspect its properties, effects, timing, source and keyframe curves. Read-only.'));
      return;
    }
    var detail = state.inspector;
    if (!detail || detail.loading) {
      meta.textContent = state.selection.label;
      body.appendChild(el('div', 'inspector-empty', 'Loading clip details…'));
      return;
    }
    if (detail.error) {
      meta.textContent = state.selection.label;
      body.appendChild(el('div', 'inspector-empty', detail.error));
      return;
    }
    meta.textContent = detail.component + ' · ' + detail.trackName;
    var header = el('div', 'insp-section');
    header.appendChild(el('div', 'insp-name', detail.name));
    header.appendChild(el('div', 'panel-meta', detail.component + ' clip on track ' + detail.trackName + ' (' + detail.trackKind + ')'));
    body.appendChild(header);
    var timing = el('div', 'insp-section');
    timing.appendChild(el('div', 'insp-title', 'Timing'));
    addInspRows(timing, [
      ['start', timecode(detail.timing.start) + '  (' + detail.timing.start + ')'],
      ['end', timecode(detail.timing.end) + '  (' + detail.timing.end + ')'],
      ['duration', timecode(detail.timing.duration)],
      ['source', detail.timing.sourceIn + ' \\u2192 ' + detail.timing.sourceOut + ' frames'],
      ['speed', detail.timing.speed.numerator + '/' + detail.timing.speed.denominator]
    ]);
    body.appendChild(timing);
    var source = el('div', 'insp-section');
    source.appendChild(el('div', 'insp-title', 'Source'));
    addInspRows(source, [
      ['asset', detail.source.name],
      ['kind', detail.source.kind + (detail.source.hasAudio ? ' · has audio' : '')],
      ['duration', detail.source.durationFrames !== null ? timecode(detail.source.durationFrames) : (detail.source.durationSeconds !== null ? Number(detail.source.durationSeconds).toFixed(2) + ' s' : '–')],
      ['resolution', detail.source.width !== null ? detail.source.width + '\\u00D7' + detail.source.height : '–'],
      ['codec', detail.source.codec || '–']
    ]);
    body.appendChild(source);
    var props = el('div', 'insp-section');
    props.appendChild(el('div', 'insp-title', 'Properties'));
    addInspRows(props, [
      ['opacity', String(detail.properties.opacity)],
      ['transform', 'x ' + detail.properties.transform.x + ' · y ' + detail.properties.transform.y + ' · ' + detail.properties.transform.width + '\\u00D7' + detail.properties.transform.height + ' · rot ' + detail.properties.transform.rotation],
      ['crop', 'T ' + detail.properties.crop.top + ' R ' + detail.properties.crop.right + ' B ' + detail.properties.crop.bottom + ' L ' + detail.properties.crop.left],
      ['audio', 'vol ' + detail.properties.audio.volume + ' · pan ' + detail.properties.audio.pan + (detail.properties.audio.muted ? ' · muted' : '')],
      ['linked', detail.properties.linkedClipIds.length ? detail.properties.linkedClipIds.length + ' clip(s)' : 'none']
    ]);
    body.appendChild(props);
    var effects = el('div', 'insp-section');
    effects.appendChild(el('div', 'insp-title', 'Effects (' + detail.effects.length + ')'));
    if (!detail.effects.length) effects.appendChild(el('div', 'panel-meta', 'No effects on this clip.'));
    detail.effects.forEach(function (effect) {
      var box = el('div', 'insp-effect');
      var head = el('div', 'insp-effect-head');
      head.appendChild(el('span', 'insp-effect-name', effect.service));
      head.appendChild(el('span', 'insp-enabled' + (effect.enabled ? '' : ' off'), effect.enabled ? 'on' : 'off'));
      box.appendChild(head);
      var paramNames = Object.keys(effect.parameters || {});
      if (paramNames.length) {
        addInspRows(box, paramNames.map(function (name) { return [name, String(effect.parameters[name])]; }));
      }
      var kfNames = Object.keys(effect.keyframes || {});
      kfNames.forEach(function (name) {
        var wrap = el('div', 'insp-kf');
        wrap.appendChild(el('div', 'insp-kf-name', name));
        wrap.appendChild(keyframeCurveSvg(effect.keyframes[name], detail.timing.duration));
        box.appendChild(wrap);
      });
      effects.appendChild(box);
    });
    body.appendChild(effects);
    addKeyframeTracks(body, 'Property keyframe curves', detail.propertyKeyframes, detail.timing.duration);
  }

  function renderBin() {
    var grid = $('bin-grid');
    if (!grid) return;
    clear(grid);
    var assets = state.snapshot && state.snapshot.assets ? state.snapshot.assets : [];
    var usedCount = 0;
    assets.forEach(function (asset) { if (asset.used) usedCount += 1; });
    $('bin-meta').textContent = assets.length
      ? assets.length + ' assets · ' + usedCount + ' used' + (state.assetFilter ? ' · filter active' : '')
      : '';
    if (!assets.length) {
      grid.appendChild(el('div', 'bin-empty', 'No media assets imported yet.'));
      return;
    }
    assets.forEach(function (asset) {
      var card = el('button', 'bin-card' + (state.assetFilter === asset.id ? ' active' : ''));
      card.type = 'button';
      card.title = asset.name + (asset.used ? ' — used in ' + asset.clipCount + ' clip(s)' : ' — not used');
      var thumb = el('div', 'bin-thumb' + (asset.kind === 'audio' ? ' audio-thumb' : ''));
      if (asset.kind === 'audio') {
        var bars = el('div', 'bin-audio-bars');
        var heights = [34, 62, 82, 50, 74, 40, 66, 48, 78, 38];
        heights.forEach(function (h) { var b = el('span'); b.style.height = h + '%'; bars.appendChild(b); });
        thumb.appendChild(bars);
      } else {
        var img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = api('/api/asset/thumbnail', withHistory({ projectId: state.projectId, assetId: asset.id, width: 160 }));
        img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
        thumb.appendChild(img);
      }
      card.appendChild(thumb);
      card.appendChild(el('div', 'bin-card-name', asset.name));
      var meta = el('div', 'bin-card-meta');
      var durationText = asset.durationFrames !== null && asset.durationFrames !== undefined
        ? timecode(asset.durationFrames)
        : (asset.durationSeconds !== null && asset.durationSeconds !== undefined ? Number(asset.durationSeconds).toFixed(1) + 's' : '–');
      meta.appendChild(el('span', null, durationText));
      meta.appendChild(el('span', 'bin-badge ' + (asset.used ? 'used' : 'unused'), asset.used ? 'used' : 'unused'));
      card.appendChild(meta);
      card.addEventListener('click', function () {
        state.assetFilter = state.assetFilter === asset.id ? null : asset.id;
        renderBin();
        if (state.snapshot) renderTimeline(null, null);
      });
      grid.appendChild(card);
    });
  }

  function refreshHistory() {
    if (!state.projectId) return;
    var pid = state.projectId;
    fetch(api('/api/revisions', { projectId: pid }))
      .then(function (response) { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .then(function (payload) {
        if (!payload || !payload.ok || state.projectId !== pid) return;
        state.history = {
          revisions: payload.revisions || [],
          checkpoints: payload.checkpoints || [],
          currentRevision: payload.currentRevision
        };
        renderHistoryBar();
      })
      .catch(function () {});
  }

  function historyIndexForRevision(revision) {
    var list = state.history.revisions || [];
    for (var i = 0; i < list.length; i++) if (list[i].revision === revision) return i;
    return -1;
  }

  function renderHistoryBar() {
    var slider = $('history-slider');
    if (!slider) return;
    var list = state.history.revisions || [];
    var checkpoints = state.history.checkpoints || [];
    var viewed = state.historyView ? state.historyView.revision : null;
    var displayed = viewed !== null ? viewed : (state.snapshot ? state.snapshot.revision : (state.live ? state.live.revision : null));
    var index = displayed === null ? -1 : historyIndexForRevision(displayed);
    if (index < 0 && list.length) {
      index = 0;
      for (var i = 0; i < list.length; i++) if (list[i].revision <= displayed) index = i;
    }
    slider.max = String(Math.max(0, list.length - 1));
    slider.value = String(Math.max(0, index));
    slider.disabled = list.length === 0;
    $('history-readout').textContent = displayed === null ? 'rev –' : (state.historyView ? 'viewing rev ' + displayed : 'rev ' + displayed + ' · live');
    var banner = $('history-banner');
    var liveBtn = $('btn-live');
    var pin = $('history-pin');
    if (state.historyView) {
      banner.hidden = false;
      banner.textContent = state.historyView.kind === 'checkpoint'
        ? 'viewing checkpoint “' + state.historyView.checkpoint + '” · rev ' + state.historyView.revision + ' — read-only'
        : 'viewing rev ' + state.historyView.revision + ' — read-only';
      liveBtn.hidden = false;
      pin.disabled = false;
      pin.checked = !!state.historyView.pinned;
    } else {
      banner.hidden = true;
      liveBtn.hidden = true;
      pin.disabled = true;
      pin.checked = false;
    }
    var cpBox = $('history-checkpoints');
    clear(cpBox);
    checkpoints.forEach(function (checkpoint) {
      var chip = el('button', 'checkpoint-chip', '\\u2605 ' + checkpoint.name + ' @ rev ' + checkpoint.revision);
      chip.type = 'button';
      chip.title = 'Preview checkpoint ' + checkpoint.name + ' (read-only)';
      if (state.historyView && state.historyView.kind === 'checkpoint' && state.historyView.checkpoint === checkpoint.name) chip.classList.add('active');
      chip.addEventListener('click', function () { viewCheckpoint(checkpoint.name); });
      cpBox.appendChild(chip);
    });
  }

  function applyHistoricalSnapshot(snapshot, diff, historyView) {
    if (!snapshot) return;
    if (state.playing) stopPlayback(false);
    state.historyView = historyView;
    state.snapshot = snapshot;
    state.diff = diff || null;
    state.historyIndex = 0;
    var maxFrame = Math.max(0, snapshot.duration);
    if (state.playhead > maxFrame) state.playhead = maxFrame;
    if (snapshot.duration === 0) state.playhead = 0;
    if (state.outPoint !== null && state.outPoint > snapshot.duration) state.outPoint = null;
    if (state.inPoint !== null && state.inPoint > snapshot.duration) state.inPoint = null;
    state.ghost = null;
    renderAllPanels();
    renderTimeline(null, state.previous);
    if (state.selection && state.selection.kind === 'clip' && state.selection.clipId) fetchInspector(state.selection.clipId);
    scheduleStill(0);
  }

  function viewRevision(revision, keepPin) {
    if (!state.projectId) return;
    var seq = ++state.historySeq;
    var pinned = keepPin ? !!(state.historyView && state.historyView.pinned) : false;
    fetch(api('/api/snapshot', { projectId: state.projectId, revision: revision }))
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (result) {
        if (seq !== state.historySeq) return;
        if (!result.ok || !result.body || !result.body.ok) { showToast('Could not load rev ' + revision); return; }
        applyHistoricalSnapshot(result.body.snapshot, result.body.diff, {
          kind: 'revision', revision: result.body.revision, checkpoint: null, pinned: pinned
        });
      })
      .catch(function () { if (seq === state.historySeq) showToast('Could not load rev ' + revision); });
  }

  function viewCheckpoint(name) {
    if (!state.projectId) return;
    var seq = ++state.historySeq;
    fetch(api('/api/snapshot', { projectId: state.projectId, checkpoint: name }))
      .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body }; }); })
      .then(function (result) {
        if (seq !== state.historySeq) return;
        if (!result.ok || !result.body || !result.body.ok) { showToast('Could not load checkpoint'); return; }
        applyHistoricalSnapshot(result.body.snapshot, null, {
          kind: 'checkpoint', revision: result.body.revision, checkpoint: name, pinned: false
        });
      })
      .catch(function () { if (seq === state.historySeq) showToast('Could not load checkpoint'); });
  }

  function returnToLive() {
    state.historySeq += 1;
    if (!state.historyView) return;
    if (!state.live) { state.historyView = null; fetchState(false); return; }
    if (state.playing) stopPlayback(false);
    state.historyView = null;
    state.snapshot = state.live;
    state.diff = state.diffByRevision[state.live.revision] || state.diff;
    var maxFrame = Math.max(0, state.snapshot.duration);
    if (state.playhead > maxFrame) state.playhead = maxFrame;
    renderAllPanels();
    renderTimeline(null, state.previous);
    scheduleStill(0);
  }

  function updateProjectEntry(snapshot) {
    if (!snapshot || !snapshot.projectId) return;
    var found = false;
    for (var i = 0; i < state.projects.length; i++) {
      if (state.projects[i].id === snapshot.projectId) {
        state.projects[i].revision = snapshot.revision;
        found = true;
        break;
      }
    }
    if (!found) state.projects.push({ id: snapshot.projectId, name: snapshot.name, revision: snapshot.revision, updatedAt: snapshot.revisedAt });
    renderProjectSelect();
  }

  function applyRevision(snapshot, diff, fromEvent) {
    state.live = snapshot;
    if (snapshot && snapshot.projectId) state.projectId = snapshot.projectId;
    if (state.historyView && state.historyView.pinned) {
      updateProjectEntry(snapshot);
      refreshHistory();
      renderHistoryBar();
      if (fromEvent && diff) showToast((diff.summary || diff.operation || 'updated') + ' · rev ' + snapshot.revision + ' (pinned view)');
      return;
    }
    if (state.historyView) state.historyView = null;
    state.historySeq += 1;
    var previous = state.snapshot;
    state.previous = previous;
    state.snapshot = snapshot;
    state.diff = diff || null;
    if (diff) state.diffByRevision[snapshot.revision] = diff;
    var revision = snapshot.revision;
    updateProjectEntry(snapshot);
    var maxFrame = Math.max(0, snapshot.duration);
    if (state.playhead > maxFrame) state.playhead = maxFrame;
    if (snapshot.duration === 0) state.playhead = 0;
    if (state.outPoint !== null && state.outPoint > snapshot.duration) state.outPoint = null;
    if (state.inPoint !== null && state.inPoint > snapshot.duration) state.inPoint = null;
    if (!state.playing && state.followAgent && diff && diff.region) {
      var target = diff.region.start;
      if (snapshot.duration > 0) target = Math.min(target, snapshot.duration - 1);
      state.playhead = Math.max(0, target);
    }
    if (diff) markAgentEdit(diff, snapshot);
    renderAllPanels();
    renderProjectSelect();
    renderTimeline(diff, previous);
    refreshHistory();
    if (state.selection && state.selection.kind === 'clip' && state.selection.clipId) fetchInspector(state.selection.clipId);
    if (!state.playing) {
      if (state.followAgent) updatePlayheadDom(true);
      scheduleStill(110);
    }
    if (diff && fromEvent) {
      var label = diff.summary || diff.operation || 'updated';
      showToast(label + ' · rev ' + revision);
    }
  }

  function applyState(payload, animate) {
    state.projects = payload.projects || [];
    state.preview = payload.preview || { melt: false, ffmpeg: false };
    state.activity = payload.activity || [];
    state.jobs = payload.jobs || [];
    ensureJobTimer();
    state.chat = payload.chat || [];
    state.chatSeen = {};
    state.chat.forEach(function (m) { state.chatSeen[m.id] = true; });
    if (payload.presence) state.presence = payload.presence;
    if (!state.projectId && payload.selectedProjectId) state.projectId = payload.selectedProjectId;
    var incoming = payload.snapshot || null;
    if (incoming) {
      state.live = incoming;
      if (state.historyView && state.historyView.pinned) {
        updateProjectEntry(incoming);
        renderHistoryBar();
        refreshHistory();
        state.loaded = true;
        return;
      }
      if (state.historyView) state.historyView = null;
      state.historySeq += 1;
      var previous = state.snapshot;
      if (previous && previous.projectId !== incoming.projectId) {
        state.selection = null;
        state.assetFilter = null;
        state.inspector = null;
        state.inspectorClipId = null;
        state.ghost = null;
        updateTargetChip();
        renderInspector();
      }
      state.snapshot = incoming;
      state.projectId = incoming.projectId;
      state.diff = payload.latestDiff || null;
      if (payload.latestDiff) state.diffByRevision[incoming.revision] = payload.latestDiff;
      var isNewRevision = !!(animate && previous && incoming.projectId === previous.projectId && incoming.revision !== previous.revision);
      if (isNewRevision) {
        state.previous = previous;
        var diff = payload.latestDiff || null;
        if (!state.playing && state.followAgent && diff && diff.region) {
          var target = diff.region.start;
          if (incoming.duration > 0) target = Math.min(target, incoming.duration - 1);
          state.playhead = Math.max(0, target);
        }
        if (diff) markAgentEdit(diff, incoming);
        renderAllPanels();
        renderProjectSelect();
        renderTimeline(diff, previous);
        refreshHistory();
        if (state.selection && state.selection.kind === 'clip' && state.selection.clipId) fetchInspector(state.selection.clipId);
        if (!state.playing) {
          if (state.followAgent) updatePlayheadDom(true);
          scheduleStill(110);
        }
        if (diff) showToast((diff.summary || diff.operation) + ' · rev ' + incoming.revision);
      } else {
        if (!previous || previous.projectId !== incoming.projectId) {
          state.playhead = 0;
          state.inPoint = null;
          state.outPoint = null;
          if (state.playing) cancelRangePreview();
        } else if (!state.playing && state.playhead > Math.max(0, incoming.duration)) {
          state.playhead = Math.max(0, incoming.duration);
        }
        renderAllPanels();
        renderProjectSelect();
        renderTimeline(null, previous);
        refreshHistory();
        if (!state.playing) scheduleStill(0);
      }
    } else {
      if (state.playing) cancelRangePreview();
      state.snapshot = null;
      state.diff = null;
      renderAllPanels();
      renderProjectSelect();
      renderTimeline(null, null);
      clearMonitor('No project open. Create or open a project through MCP to watch it here.');
    }
    state.loaded = true;
  }

  function fetchState(animate) {
    var params = state.projectId ? { projectId: state.projectId } : {};
    fetch(api('/api/state', params))
      .then(function (response) { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .then(function (payload) { if (payload && payload.ok) applyState(payload, animate); })
      .catch(function () { $('disconnected').hidden = false; });
  }

  function selectProject(id) {
    if (state.playing) stopPlayback(false);
    state.projectId = id;
    state.playhead = 0;
    state.inPoint = null;
    state.outPoint = null;
    state.followAgent = true;
    state.historyView = null;
    state.ghost = null;
    state.selection = null;
    state.assetFilter = null;
    state.inspector = null;
    state.agentEdit = null;
    updateTargetChip();
    renderInspector();
    updateFollowButton();
    fetchState(false);
  }

  function onToolEvent(call) {
    var entry = null;
    var existing = null;
    for (var i = 0; i < state.activity.length; i++) {
      if (state.activity[i].id === call.id) { existing = state.activity[i]; break; }
    }
    if (existing) {
      existing.finishedAt = call.finishedAt;
      existing.status = call.finishedAt ? (call.ok === false ? 'failed' : 'succeeded') : 'running';
      existing.revision = call.revision !== null && call.revision !== undefined ? call.revision : existing.revision;
      existing.error = call.error;
      existing.projectId = call.projectId !== undefined ? call.projectId : existing.projectId;
      existing.description = call.description || existing.description;
      entry = existing;
    } else {
      entry = {
        id: call.id,
        tool: call.tool,
        description: call.description,
        presenceText: call.presenceText,
        startedAt: call.startedAt,
        finishedAt: call.finishedAt,
        status: call.finishedAt ? (call.ok === false ? 'failed' : 'succeeded') : 'running',
        revision: call.revision !== null && call.revision !== undefined ? call.revision : null,
        projectId: call.projectId !== undefined ? call.projectId : null,
        error: call.error,
        summary: null,
        chips: [],
        gesture: null
      };
      state.activity.push(entry);
      if (state.activity.length > 80) state.activity.shift();
    }
    if (entry.revision !== null && entry.revision !== undefined) {
      var diff = state.diffByRevision[entry.revision];
      if (!diff && state.snapshot && entry.revision === state.snapshot.revision) diff = state.diff;
      if (diff) {
        entry.summary = diff.summary;
        entry.chips = diff.chips || [];
        entry.gesture = diff.gesture;
      } else {
        (function (revision, targetEntry, projectId) {
          fetch(api('/api/diff', { projectId: projectId || state.projectId, revision: revision }))
            .then(function (r) { return r.json(); })
            .then(function (payload) {
              if (payload && payload.ok && payload.diff) {
                state.diffByRevision[revision] = payload.diff;
                targetEntry.summary = payload.diff.summary;
                targetEntry.chips = payload.diff.chips || [];
                targetEntry.gesture = payload.diff.gesture;
                renderActivity();
              }
            })
            .catch(function () {});
        })(entry.revision, entry, entry.projectId);
      }
    }
    renderActivity();
  }

  function ensureJobTimer() {
    if (state.jobTimer) return;
    state.jobTimer = setInterval(function () {
      var running = false;
      for (var i = 0; i < state.jobs.length; i++) if (state.jobs[i].status === 'running' || state.jobs[i].status === 'queued') running = true;
      if (running) renderJobs();
      else { clearInterval(state.jobTimer); state.jobTimer = null; }
    }, 1000);
  }

  function onJobEvent(job) {
    var found = false;
    for (var i = 0; i < state.jobs.length; i++) {
      if (state.jobs[i].id === job.id) { state.jobs[i] = job; found = true; break; }
    }
    if (!found) state.jobs.push(job);
    if (state.jobs.length > 30) state.jobs.shift();
    ensureJobTimer();
    renderJobs();
  }

  function onChatEvent(message) {
    if (state.chatSeen[message.id]) return;
    state.chatSeen[message.id] = true;
    state.chat.push(message);
    if (state.chat.length > 200) state.chat.shift();
    renderChat();
    var box = $('chat-messages');
    box.scrollTop = box.scrollHeight;
  }

  function connectEvents() {
    if (typeof EventSource === 'undefined') return;
    var source = new EventSource(api('/api/events'));
    source.onopen = function () { $('disconnected').hidden = true; };
    source.onerror = function () { $('disconnected').hidden = false; };
    source.addEventListener('state', function () {
      fetchState(true);
    });
    source.addEventListener('revision', function (event) {
      try {
        var data = JSON.parse(event.data);
        if (!state.projectId || data.projectId === state.projectId) applyRevision(data.snapshot, data.diff, true);
      } catch (e2) {}
    });
    source.addEventListener('project', function () {
      fetchState(true);
    });
    source.addEventListener('tool', function (event) {
      try { onToolEvent(JSON.parse(event.data).call); } catch (e3) {}
    });
    source.addEventListener('job', function (event) {
      try { onJobEvent(JSON.parse(event.data).job); } catch (e4) {}
    });
    source.addEventListener('chat', function (event) {
      try { onChatEvent(JSON.parse(event.data).message); } catch (e5) {}
    });
    source.addEventListener('presence', function (event) {
      try {
        var data = JSON.parse(event.data);
        if (data && data.presence) { state.presence = data.presence; renderPresence(); }
      } catch (e6) {}
    });
  }

  function sendChat() {
    var input = $('chat-input');
    var text = input.value.trim();
    if (!text) return;
    input.value = '';
    var body = { text: text };
    if (state.projectId) body.projectId = state.projectId;
    if (state.selection) {
      body.target = {
        kind: state.selection.kind,
        clipId: state.selection.clipId,
        frame: state.selection.frame,
        timecode: state.selection.timecode,
        label: state.selection.kind === 'clip' ? state.selection.label : ('frame ' + state.selection.frame)
      };
    }
    fetch(api('/api/chat'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + token
      },
      body: JSON.stringify(body)
    })
      .then(function (response) { if (!response.ok) throw new Error('HTTP ' + response.status); return response.json(); })
      .then(function (payload) {
        if (payload && payload.ok && payload.message) onChatEvent(payload.message);
      })
      .catch(function () { showToast('Could not send message'); });
  }

  function bindScrubbing() {
    var viewport = $('timeline-viewport');
    var dragging = false;
    var moved = false;
    var startX = 0;
    var startY = 0;
    var startedOnRuler = false;
    function frameFromEvent(event) {
      var rect = $('timeline-canvas').getBoundingClientRect();
      var x = event.clientX - rect.left;
      var frame = Math.round(x / pxPerFrame());
      return Math.max(0, Math.min(currentDuration(), frame));
    }
    viewport.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return;
      if (event.target && event.target.closest && (event.target.closest('.playhead') || event.target.closest('.clip'))) return;
      dragging = true;
      moved = false;
      startX = event.clientX;
      startY = event.clientY;
      startedOnRuler = !!(event.target && event.target.closest && event.target.closest('.ruler'));
      if (viewport.setPointerCapture) { try { viewport.setPointerCapture(event.pointerId); } catch (e) {} }
      setPlayhead(frameFromEvent(event), true);
      event.preventDefault();
    });
    viewport.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      if (Math.abs(event.clientX - startX) > 3 || Math.abs(event.clientY - startY) > 3) moved = true;
      setPlayhead(frameFromEvent(event), true);
    });
    function endDrag() {
      if (dragging && !moved && startedOnRuler && state.snapshot) selectFrame(state.playhead);
      dragging = false;
    }
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', function () { dragging = false; });
    viewport.addEventListener('click', function (event) {
      var clipNode = event.target && event.target.closest ? event.target.closest('.clip') : null;
      if (clipNode && clipNode.dataset && clipNode.dataset.clipId) selectClip(clipNode.dataset.clipId);
    });
    viewport.addEventListener('scroll', function () {
      var heads = $('timeline-heads');
      heads.scrollTop = viewport.scrollTop;
      updateAgentIndicator();
    });
    viewport.addEventListener('wheel', function (event) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      var delta = event.deltaY < 0 ? 1.15 : 0.87;
      setZoom(state.pixelsPerSecond * delta);
    }, { passive: false });
  }

  function setZoom(value) {
    var next = Math.max(2, Math.min(160, value));
    if (next === state.pixelsPerSecond) return;
    var viewport = $('timeline-viewport');
    var oldPpm = pxPerFrame();
    var centerFrame = (viewport.scrollLeft + viewport.clientWidth / 2) / oldPpm;
    state.pixelsPerSecond = next;
    layout.zoom = next;
    saveLayout();
    $('zoom-slider').value = String(Math.round(next));
    renderTimeline(null, null);
    viewport.scrollLeft = Math.max(0, centerFrame * pxPerFrame() - viewport.clientWidth / 2);
  }

  function toggleGhostForEntry(revision, entryId) {
    if (state.ghost && state.ghost.entryId === entryId) {
      state.ghost = null;
      renderActivity();
      if (state.snapshot) renderTimeline(null, null);
      return;
    }
    if (!state.projectId || revision <= 0) return;
    fetch(api('/api/snapshot', { projectId: state.projectId, revision: revision - 1 }))
      .then(function (response) { return response.json(); })
      .then(function (payload) {
        if (!payload || !payload.ok || !payload.snapshot) { showToast('Could not load rev ' + (revision - 1)); return; }
        state.ghost = { revision: revision - 1, snapshot: payload.snapshot, mix: 0.5, entryId: entryId };
        renderActivity();
        if (state.snapshot) renderTimeline(null, null);
      })
      .catch(function () { showToast('Could not load rev ' + (revision - 1)); });
  }

  function isTypingTarget(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'input' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function shuttleStop() {
    var wasShuttling = state.shuttle.timer !== null;
    if (state.shuttle.timer) { clearInterval(state.shuttle.timer); state.shuttle.timer = null; }
    state.shuttle.direction = 0;
    state.shuttle.speed = 1;
    var video = $('monitor-video');
    if (video) { try { video.playbackRate = 1; } catch (e) {} }
    if (wasShuttling && !state.playing && state.snapshot) scheduleStill(0);
  }

  function shuttleForward() {
    if (state.historyView) return;
    if (state.playing) {
      state.shuttle.speed = Math.min(4, state.shuttle.speed < 1 ? 2 : state.shuttle.speed * 2);
      var video = $('monitor-video');
      if (video) { try { video.playbackRate = state.shuttle.speed; } catch (e) {} }
      state.shuttle.direction = 1;
      showToast('Play ' + state.shuttle.speed + '\\u00D7');
      return;
    }
    shuttleStop();
    state.shuttle.direction = 1;
    state.shuttle.speed = 1;
    togglePlay();
  }

  function shuttleBackward() {
    if (state.historyView) return;
    if (state.playing) stopPlayback(false);
    if (state.shuttle.direction === -1) state.shuttle.speed = Math.min(8, state.shuttle.speed * 2);
    else shuttleStop();
    state.shuttle.direction = -1;
    state.shuttle.speed = state.shuttle.speed || 1;
    if (state.shuttle.timer) clearInterval(state.shuttle.timer);
    var step = function () {
      if (!state.snapshot) { shuttleStop(); return; }
      var delta = Math.max(1, Math.round(fpsNumber() * state.shuttle.speed * 0.15));
      state.playhead = Math.max(0, state.playhead - delta);
      updatePlayheadDom(true);
      $('timecode').textContent = timecode(state.playhead);
      scheduleStill(150);
      if (state.playhead <= 0) {
        shuttleStop();
        scheduleStill(0);
      }
    };
    state.shuttle.timer = setInterval(step, 60);
    showToast('Shuttle back ' + state.shuttle.speed + '\\u00D7');
  }

  function toggleMute() {
    state.previewMuted = !state.previewMuted;
    layout.muted = state.previewMuted;
    saveLayout();
    applyMuteState();
  }

  function bindTransportKeys() {
    document.addEventListener('keydown', function (event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      var key = event.key;
      if (key === ' ' || key === 'Spacebar') {
        event.preventDefault();
        shuttleStop();
        if (state.historyView) return;
        togglePlay();
      } else if (key === 'ArrowLeft') {
        event.preventDefault();
        shuttleStop();
        if (state.playing) stopPlayback(false);
        setPlayhead(state.playhead - 1, true);
      } else if (key === 'ArrowRight') {
        event.preventDefault();
        shuttleStop();
        if (state.playing) stopPlayback(false);
        setPlayhead(state.playhead + 1, true);
      } else if (key === 'Home') {
        event.preventDefault();
        shuttleStop();
        if (state.playing) stopPlayback(false);
        setPlayhead(0, true);
      } else if (key === 'End') {
        event.preventDefault();
        shuttleStop();
        if (state.playing) stopPlayback(false);
        setPlayhead(Math.max(0, currentDuration() - 1), true);
      } else if (key === 'j' || key === 'J') {
        event.preventDefault();
        shuttleBackward();
      } else if (key === 'k' || key === 'K') {
        event.preventDefault();
        shuttleStop();
        if (state.playing) stopPlayback(true);
      } else if (key === 'l' || key === 'L') {
        event.preventDefault();
        shuttleForward();
      } else if (key === 'm' || key === 'M') {
        event.preventDefault();
        toggleMute();
      }
    });
  }

  function bindControls() {
    $('chat-form').addEventListener('submit', function (event) {
      event.preventDefault();
      sendChat();
    });
    $('chat-input').addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendChat();
      }
    });
    $('project-select').addEventListener('change', function (event) {
      if (event.target.value) selectProject(event.target.value);
    });
    $('btn-play').addEventListener('click', togglePlay);
    $('btn-step-back').addEventListener('click', function () { setPlayhead(state.playhead - 1, true); });
    $('btn-step-forward').addEventListener('click', function () { setPlayhead(state.playhead + 1, true); });
    $('btn-set-in').addEventListener('click', function () {
      if (state.inPoint === Math.round(state.playhead)) state.inPoint = null;
      else state.inPoint = Math.round(state.playhead);
      updateTransport();
    });
    $('btn-set-out').addEventListener('click', function () {
      if (state.outPoint === Math.round(state.playhead)) state.outPoint = null;
      else state.outPoint = Math.round(state.playhead);
      updateTransport();
    });
    $('btn-follow').addEventListener('click', function () {
      state.followAgent = !state.followAgent;
      updateFollowButton();
      if (state.followAgent && state.diff && state.diff.region) {
        if (state.playing) stopPlayback(false);
        var target = state.diff.region.start;
        if (state.snapshot && state.snapshot.duration > 0) target = Math.min(target, state.snapshot.duration - 1);
        state.playhead = Math.max(0, target);
        updatePlayheadDom(true);
        scheduleStill(120);
      }
    });
    $('zoom-slider').addEventListener('input', function (event) { setZoom(Number(event.target.value)); });
    $('btn-zoom-in').addEventListener('click', function () { setZoom(state.pixelsPerSecond * 1.25); });
    $('btn-zoom-out').addEventListener('click', function () { setZoom(state.pixelsPerSecond / 1.25); });
    $('quality-select').addEventListener('change', function () { stopPlayback(true); });
    $('btn-mute').addEventListener('click', toggleMute);
    $('history-slider').addEventListener('input', function (event) {
      var list = state.history.revisions || [];
      var index = Number(event.target.value);
      if (!list[index]) return;
      var revision = list[index].revision;
      if (state.historySliderTimer) clearTimeout(state.historySliderTimer);
      state.historySliderTimer = setTimeout(function () {
        state.historySliderTimer = null;
        viewRevision(revision, true);
      }, 100);
    });
    $('btn-live').addEventListener('click', returnToLive);
    $('history-pin').addEventListener('change', function (event) {
      if (state.historyView) state.historyView.pinned = !!event.target.checked;
    });
    $('ghost-close').addEventListener('click', function () {
      state.ghost = null;
      renderActivity();
      if (state.snapshot) renderTimeline(null, null);
    });
    $('ghost-slider').addEventListener('input', function (event) {
      if (!state.ghost) return;
      state.ghost.mix = Math.max(0, Math.min(1, Number(event.target.value) / 100));
      applyGhostMix();
    });
    $('activity-feed').addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-see-prev]') : null;
      if (!button) return;
      var revision = Number(button.getAttribute('data-see-prev'));
      var entryId = button.getAttribute('data-entry-id');
      if (isFinite(revision) && revision > 0) toggleGhostForEntry(revision, entryId);
    });
    $('chat-target-clear').addEventListener('click', clearSelection);
    $('timecode').addEventListener('click', function () { if (state.snapshot) selectFrame(state.playhead); });
    $('monitor-frame').addEventListener('click', function () { if (state.snapshot) selectFrame(state.playhead); });
    $('jobs-list').addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-verify-job]') : null;
      if (button) requestVerify(button.getAttribute('data-verify-job'));
    });
    $('offscreen-indicator').addEventListener('click', function () {
      var frame = Number(this.getAttribute('data-frame'));
      if (!isFinite(frame)) return;
      var viewport = $('timeline-viewport');
      var x = frame * pxPerFrame();
      viewport.scrollLeft = Math.max(0, x - viewport.clientWidth / 3);
      updateAgentIndicator();
    });
    bindTransportKeys();
    bindScrubbing();
  }

  loadLayout();
  state.pixelsPerSecond = layout.zoom;
  state.previewMuted = layout.muted !== false;
  $('zoom-slider').value = String(Math.round(state.pixelsPerSecond));
  applyLayout();
  applyMuteState();
  bindControls();
  bindSplitters();
  connectEvents();
  fetchState(false);
})();`;
