export const STUDIO_JS = `(function () {
  'use strict';

  var token = document.body.getAttribute('data-token') || new URLSearchParams(location.search).get('token') || '';
  function $(id) { return document.getElementById(id); }

  var state = {
    projectId: null,
    projects: [],
    snapshot: null,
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
    playStale: false,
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
    headEls: {},
    loaded: false,
    toastTimer: null
  };

  var LAYOUT_KEY = 'kdenlive-studio-layout-v1';
  var layout = {
    sideWidth: 430,
    timelineHeight: 0,
    activitySize: 50,
    collapsed: { monitor: false, activity: false, chat: false, timeline: false },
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
      if (saved.collapsed && typeof saved.collapsed === 'object') {
        ['monitor', 'activity', 'chat', 'timeline'].forEach(function (key) {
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

  function applyLayout() {
    var app = $('app');
    if (layout.sideWidth > 0) app.style.setProperty('--side-width', clampSideWidth(layout.sideWidth) + 'px');
    if (layout.timelineHeight > 0) app.style.setProperty('--timeline-height', clampTimelineHeight(layout.timelineHeight) + 'px');
    else app.style.removeProperty('--timeline-height');
    layout.activitySize = Math.max(18, Math.min(82, layout.activitySize));
    app.style.setProperty('--activity-size', layout.activitySize + '%');
    ['monitor', 'activity', 'chat', 'timeline'].forEach(function (key) {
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
          event.preventDefault();
          var startX = event.clientX;
          var startY = event.clientY;
          var app = $('app');
          var sideColumn = document.querySelector('.side-column');
          var activityPanel = document.querySelector('.activity-panel');
          var timelinePanel = document.querySelector('.timeline-panel');
          var startSide = sideColumn.getBoundingClientRect().width;
          var startTimeline = timelinePanel.getBoundingClientRect().height;
          var sideHeight = sideColumn.getBoundingClientRect().height - 6;
          var startActivity = activityPanel.getBoundingClientRect().height;
          var move = function (ev) {
            if (mode === 'side') {
              layout.sideWidth = clampSideWidth(startSide - (ev.clientX - startX));
              app.style.setProperty('--side-width', layout.sideWidth + 'px');
            } else if (mode === 'timeline') {
              layout.timelineHeight = clampTimelineHeight(startTimeline - (ev.clientY - startY));
              app.style.setProperty('--timeline-height', layout.timelineHeight + 'px');
            } else if (mode === 'activity') {
              var next = startActivity + (ev.clientY - startY);
              layout.activitySize = Math.max(18, Math.min(82, (next / (sideHeight || 1)) * 100));
              app.style.setProperty('--activity-size', layout.activitySize + '%');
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
    return full.slice(0, 5) + '.' + full.slice(9);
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

  function renderJobs() {
    var bar = $('jobs-bar');
    clear(bar);
    var jobs = (state.jobs || []).slice(-6);
    if (!jobs.length) {
      bar.appendChild(el('span', null, 'Job queue: idle'));
      return;
    }
    jobs.forEach(function (job) {
      var percent = job.status === 'running' || job.status === 'succeeded' ? Math.round((job.progress || 0) * 100) : 0;
      var text = job.kind + ' · ' + job.status + (job.status === 'running' ? ' ' + percent + '%' : '');
      bar.appendChild(el('span', 'job-chip ' + job.status, text));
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
    var url = api('/api/preview/still', { projectId: state.projectId, frame: frame, width: 960 });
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
    state.playStale = false;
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
    return chunks;
  }

  function fetchChunk(chunk) {
    var controller = new AbortController();
    state.rangeAbort = controller;
    var timedOut = false;
    var guard = setTimeout(function () { timedOut = true; controller.abort(); }, 45000);
    var quality = $('quality-select').value;
    var url = api('/api/preview/range', { projectId: state.projectId, start: chunk.start, end: chunk.end, quality: quality });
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
    state.playStale = false;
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
    state.headEls = {};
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
      state.headEls[track.id] = head;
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
      state.headEls = {};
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
        node.className = 'clip kind-' + clip.component + (clip.linkedClipIds && clip.linkedClipIds.length ? ' linked' : '');
        node.style.left = (clip.start * ppm) + 'px';
        node.style.width = Math.max(3, clip.duration * ppm) + 'px';
        node.style.backgroundColor = clip.color;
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
      return;
    }
    var snapshot = state.snapshot;
    var fps = fpsNumber();
    var ppm = pxPerFrame();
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
    updatePlayheadDom(false);
    if (state.followAgent) updatePlayheadDom(true);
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
    updateTransport();
    updateMonitorMeta();
  }

  function applyRevision(snapshot, diff, fromEvent) {
    var previous = state.snapshot;
    state.previous = previous;
    state.snapshot = snapshot;
    if (snapshot && snapshot.projectId) state.projectId = snapshot.projectId;
    state.diff = diff || null;
    if (diff) state.diffByRevision[snapshot.revision] = diff;
    var revision = snapshot.revision;
    var found = false;
    for (var i = 0; i < state.projects.length; i++) {
      if (state.projects[i].id === snapshot.projectId) {
        state.projects[i].revision = revision;
        found = true;
        break;
      }
    }
    if (!found) {
      state.projects.push({ id: snapshot.projectId, name: snapshot.name, revision: revision, updatedAt: snapshot.revisedAt });
    }
    var maxFrame = Math.max(0, snapshot.duration);
    if (state.playhead > maxFrame) state.playhead = maxFrame;
    if (snapshot.duration === 0) state.playhead = 0;
    if (state.outPoint !== null && state.outPoint > snapshot.duration) state.outPoint = null;
    if (state.inPoint !== null && state.inPoint > snapshot.duration) state.inPoint = null;
    if (state.playing) {
      state.playStale = true;
    } else if (state.followAgent && diff && diff.region) {
      var target = diff.region.start;
      if (snapshot.duration > 0) target = Math.min(target, snapshot.duration - 1);
      state.playhead = Math.max(0, target);
    }
    renderAllPanels();
    renderProjectSelect();
    renderTimeline(diff, previous);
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
    state.chat = payload.chat || [];
    state.chatSeen = {};
    state.chat.forEach(function (m) { state.chatSeen[m.id] = true; });
    if (payload.presence) state.presence = payload.presence;
    if (!state.projectId && payload.selectedProjectId) state.projectId = payload.selectedProjectId;
    var incoming = payload.snapshot || null;
    if (incoming) {
      var previous = state.snapshot;
      state.snapshot = incoming;
      state.projectId = incoming.projectId;
      state.diff = payload.latestDiff || null;
      if (payload.latestDiff) state.diffByRevision[incoming.revision] = payload.latestDiff;
      var isNewRevision = !!(animate && previous && incoming.projectId === previous.projectId && incoming.revision !== previous.revision);
      if (isNewRevision) {
        state.previous = previous;
        var diff = payload.latestDiff || null;
        if (state.playing) {
          state.playStale = true;
        } else if (state.followAgent && diff && diff.region) {
          var target = diff.region.start;
          if (incoming.duration > 0) target = Math.min(target, incoming.duration - 1);
          state.playhead = Math.max(0, target);
        }
        renderAllPanels();
        renderProjectSelect();
        renderTimeline(diff, previous);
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

  function onJobEvent(job) {
    var found = false;
    for (var i = 0; i < state.jobs.length; i++) {
      if (state.jobs[i].id === job.id) { state.jobs[i] = job; found = true; break; }
    }
    if (!found) state.jobs.push(job);
    if (state.jobs.length > 30) state.jobs.shift();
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
    source.addEventListener('state', function (event) {
      try {
        var data = JSON.parse(event.data);
        if (data && data.state) applyState(data.state, true);
      } catch (e) {}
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
    function frameFromEvent(event) {
      var rect = $('timeline-canvas').getBoundingClientRect();
      var x = event.clientX - rect.left;
      var frame = Math.round(x / pxPerFrame());
      return Math.max(0, Math.min(currentDuration(), frame));
    }
    viewport.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return;
      if (event.target && event.target.closest && event.target.closest('.playhead')) return;
      dragging = true;
      if (viewport.setPointerCapture) { try { viewport.setPointerCapture(event.pointerId); } catch (e) {} }
      setPlayhead(frameFromEvent(event), true);
      event.preventDefault();
    });
    viewport.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      setPlayhead(frameFromEvent(event), true);
    });
    function endDrag() { dragging = false; }
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('scroll', function () {
      var heads = $('timeline-heads');
      heads.scrollTop = viewport.scrollTop;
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
    $('btn-mute').addEventListener('click', function () {
      state.previewMuted = !state.previewMuted;
      layout.muted = state.previewMuted;
      saveLayout();
      applyMuteState();
    });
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
