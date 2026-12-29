import './style.css';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (value: number, min = 0, max = 1) =>
  Math.min(max, Math.max(min, value));

/* ---------------- Clipboard ---------------- */
function flashCopied(button: HTMLElement) {
  button.classList.add('is-copied');
  const use = button.querySelector('use');
  if (use) use.setAttribute('href', '#i-check');
  window.setTimeout(() => {
    button.classList.remove('is-copied');
    if (use) use.setAttribute('href', '#i-copy');
  }, 1600);
}

async function copyText(text: string, button: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text);
    flashCopied(button);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    try {
      document.execCommand('copy');
      flashCopied(button);
    } finally {
      area.remove();
    }
  }
}

document
  .querySelectorAll<HTMLButtonElement>('[data-copy]')
  .forEach((button) => {
    button.addEventListener('click', () =>
      copyText(button.dataset.copy ?? '', button),
    );
  });

document
  .querySelectorAll<HTMLButtonElement>('[data-copy-block]')
  .forEach((button) => {
    button.addEventListener('click', () => {
      const code = button.closest('.code-block')?.querySelector('[data-code]');
      copyText(code?.textContent ?? '', button);
    });
  });

/* ---------------- Reveal on scroll ---------------- */
const revealEls = document.querySelectorAll<HTMLElement>('.reveal');
if (reduceMotion.matches || !('IntersectionObserver' in window)) {
  revealEls.forEach((el) => el.classList.add('is-visible'));
} else {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
  );
  revealEls.forEach((el) => revealObserver.observe(el));
}

/* ---------------- Hero mini timeline ---------------- */
function initHeroTimeline() {
  const root = document.getElementById('hero-timeline');
  if (!root) return;
  const playhead = root.querySelector<HTMLElement>('#mt-playhead');
  const timecode = root.querySelector<HTMLElement>('#mt-time');
  const clips = Array.from(root.querySelectorAll<HTMLElement>('.mt-clip'));
  const lane = root.querySelector<HTMLElement>('.mt-lane');
  if (!playhead || !timecode || !lane) return;

  const format = (p: number) => {
    const totalFrames = Math.round(p * 43.5 * 30);
    const frames = totalFrames % 30;
    const totalSeconds = Math.floor(totalFrames / 30);
    const s = totalSeconds % 60;
    const m = Math.floor(totalSeconds / 60) % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `00:${pad(m)}:${pad(s)}:${pad(frames)}`;
  };
  const paint = (p: number) => {
    clips.forEach((clip) => {
      const start = parseFloat(clip.style.getPropertyValue('--s')) / 100;
      clip.classList.toggle('is-filled', p >= start + 0.005);
    });
    const width = lane.clientWidth;
    playhead.style.transform = `translateX(${p * width}px)`;
    timecode.textContent = format(p);
  };

  if (reduceMotion.matches) {
    clips.forEach((c) => c.classList.add('is-filled'));
    playhead.style.transform = `translateX(${lane.clientWidth * 0.45}px)`;
    timecode.textContent = '00:00:19:15';
    return;
  }

  const cycle = 9500;
  let started = performance.now();
  const tick = (now: number) => {
    const elapsed = (now - started) % cycle;
    const p = clamp(elapsed / (cycle - 600));
    paint(p);
    requestAnimationFrame(tick);
  };
  paint(0);
  requestAnimationFrame(tick);
  reduceMotion.addEventListener('change', () => {
    started = performance.now();
    if (reduceMotion.matches) paint(0.45);
  });
}
initHeroTimeline();

/* ---------------- Scroll-driven "Watch an agent edit" ---------------- */
function initWatch() {
  const scroller = document.getElementById('watch-scroll');
  if (!scroller) return;
  const clips = Array.from(scroller.querySelectorAll<HTMLElement>('.wt-clip'));
  const feedItems = Array.from(
    scroller.querySelectorAll<HTMLElement>('#watch-feed li'),
  );
  const stills = Array.from(
    scroller.querySelectorAll<HTMLElement>('#watch-monitor .still'),
  );
  const progress = document.getElementById('watch-progress');
  const timecode = document.getElementById('watch-tc');
  const playhead = document.getElementById('wt-playhead');
  const rev = document.getElementById('watch-rev');
  const feedCount = document.getElementById('watch-feed-count');
  const steps = Array.from(
    scroller.querySelectorAll<HTMLElement>('#watch-steps li'),
  );
  const hint = document.getElementById('watch-hint');
  const feedThresholds = [0.08, 0.24, 0.42, 0.58, 0.76];
  const stillThresholds = [0.1, 0.24, 0.42, 0.62, 0.8];
  const revs = ['rev 0', 'rev 4', 'rev 5', 'rev 6', 'rev 7', 'rev 32'];
  const feedTexts = feedItems.map(
    (item) => item.querySelector<HTMLElement>('.typed')?.dataset.text ?? '',
  );

  const format = (p: number) => {
    const totalFrames = Math.round(p * 43.5 * 30);
    const frames = totalFrames % 30;
    const totalSeconds = Math.floor(totalFrames / 30);
    const s = totalSeconds % 60;
    const m = Math.floor(totalSeconds / 60) % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `00:${pad(m)}:${pad(s)}:${pad(frames)}`;
  };

  let lastP = -1;
  const paint = (p: number) => {
    if (Math.abs(p - lastP) < 0.001) return;
    lastP = p;

    clips.forEach((clip) => {
      const step = Number(clip.dataset.clip ?? 0);
      clip.classList.toggle('is-on', p >= 0.05 + step * 0.085);
    });

    let feedOn = 0;
    feedItems.forEach((item, index) => {
      const t = feedThresholds[index] ?? 0;
      const on = p >= t;
      item.classList.toggle('is-on', on);
      if (on) feedOn = index + 1;
      const typed = item.querySelector<HTMLElement>('.typed');
      if (typed) {
        const text = feedTexts[index] ?? '';
        const shown = Math.floor(clamp((p - t) / 0.075) * text.length);
        typed.textContent = text.slice(0, shown);
      }
    });
    if (feedCount)
      feedCount.textContent = `${feedOn} gesture${feedOn === 1 ? '' : 's'}`;
    steps.forEach((step, index) => {
      step.classList.toggle('is-done', index < feedOn && feedOn < 5);
      step.classList.toggle(
        'is-active',
        index === Math.min(feedOn, steps.length - 1) && feedOn < 5,
      );
      if (feedOn >= 5) step.classList.add('is-done');
    });
    hint?.classList.toggle('is-hidden', p > 0.04);

    let stillIndex = 0;
    stillThresholds.forEach((t, i) => {
      if (p >= t) stillIndex = i;
    });
    stills.forEach((img, i) =>
      img.classList.toggle('is-active', i === stillIndex),
    );

    if (progress) progress.style.transform = `scaleX(${p})`;
    if (timecode) timecode.textContent = format(p);
    if (playhead) playhead.style.setProperty('--p', String(p));
    if (rev)
      rev.textContent =
        p < 0.05
          ? revs[0]
          : revs[Math.min(revs.length - 1, Math.max(1, feedOn))];
  };

  const isStacked = () => window.matchMedia('(max-width: 820px)').matches;

  const complete = () => {
    paint(0.92);
    feedItems.forEach((item, index) => {
      const typed = item.querySelector<HTMLElement>('.typed');
      if (typed) typed.textContent = feedTexts[index] ?? '';
    });
    stills.forEach((img, i) =>
      img.classList.toggle('is-active', i === stills.length - 1),
    );
    if (progress) progress.style.transform = 'scaleX(1)';
    if (timecode) timecode.textContent = format(1);
    if (playhead) playhead.style.setProperty('--p', '1');
    if (feedCount) feedCount.textContent = `${feedItems.length} gestures`;
    if (rev) rev.textContent = 'rev 32';
    steps.forEach((step) => {
      step.classList.remove('is-active');
      step.classList.add('is-done');
    });
    hint?.classList.add('is-hidden');
  };

  if (reduceMotion.matches || isStacked()) {
    complete();
    window.addEventListener('resize', () => {
      if (isStacked() || reduceMotion.matches) complete();
    });
    return;
  }

  let ticking = false;
  const update = () => {
    ticking = false;
    if (reduceMotion.matches || isStacked()) {
      complete();
      return;
    }
    const rect = scroller.getBoundingClientRect();
    const scrollable = scroller.offsetHeight - window.innerHeight;
    const p = clamp(-rect.top / scrollable);
    paint(p);
  };
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  reduceMotion.addEventListener('change', onScroll);
  update();
}
initWatch();

/* ---------------- Videos: timelapse, scrub, tour ---------------- */
function initVideos() {
  const timelapse = document.getElementById(
    'timelapse-video',
  ) as HTMLVideoElement | null;
  const tourDialog = document.getElementById(
    'tour-dialog',
  ) as HTMLDialogElement | null;
  const tourVideo = document.getElementById(
    'tour-video',
  ) as HTMLVideoElement | null;

  if (timelapse && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !reduceMotion.matches) {
            void timelapse.play().catch(() => undefined);
          } else {
            timelapse.pause();
          }
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(timelapse);
  }

  document.querySelector('[data-tour-open]')?.addEventListener('click', () => {
    if (!tourDialog) return;
    timelapse?.pause();
    if (typeof tourDialog.showModal === 'function') {
      tourDialog.showModal();
    } else {
      tourDialog.setAttribute('open', '');
    }
    void tourVideo?.play().catch(() => undefined);
  });

  const closeTour = () => {
    if (!tourDialog) return;
    if (typeof tourDialog.close === 'function') tourDialog.close();
    else tourDialog.removeAttribute('open');
  };
  document
    .querySelector('[data-tour-close]')
    ?.addEventListener('click', closeTour);
  tourDialog?.addEventListener('click', (event) => {
    if (event.target === tourDialog) closeTour();
  });
  tourDialog?.addEventListener('close', () => {
    if (tourVideo) {
      tourVideo.pause();
      tourVideo.currentTime = 0;
    }
    if (
      timelapse &&
      !reduceMotion.matches &&
      timelapse.getBoundingClientRect().top < window.innerHeight
    ) {
      void timelapse.play().catch(() => undefined);
    }
  });
}
initVideos();

/* ---------------- Screenshot lightbox ---------------- */
function initLightbox() {
  const dialog = document.getElementById(
    'lightbox',
  ) as HTMLDialogElement | null;
  const img = document.getElementById(
    'lightbox-img',
  ) as HTMLImageElement | null;
  const caption = document.getElementById('lightbox-caption');
  if (!dialog || !img) return;
  const close = () => {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  };
  const open = (src: string, text?: string, alt?: string) => {
    img.src = src;
    img.alt = alt ?? text ?? 'Studio capture';
    if (caption && text) caption.textContent = text;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  };
  document
    .querySelectorAll<HTMLButtonElement>('[data-lightbox]')
    .forEach((button) => {
      button.addEventListener('click', () =>
        open(
          button.dataset.lightbox ?? '',
          button.dataset.caption,
          button.querySelector('img')?.alt,
        ),
      );
    });
  document
    .querySelector('[data-lightbox-close]')
    ?.addEventListener('click', close);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
}
initLightbox();

/* ---------------- Before / after slider ---------------- */
function initCompare() {
  const compare = document.getElementById('compare');
  if (!compare) return;
  const range = compare.querySelector<HTMLInputElement>('.ba-range');
  if (!range) return;
  const set = (value: number) => {
    const pos = clamp(value, 0, 100);
    range.value = String(pos);
    compare.style.setProperty('--pos', `${pos}%`);
  };
  range.addEventListener('input', () => {
    set(Number(range.value));
    compare.classList.remove('is-pristine');
  });
  set(Number(range.value));
}
initCompare();

/* ---------------- Hover-to-scrub ---------------- */
function initScrub() {
  const scrub = document.getElementById('scrub');
  if (!scrub) return;
  const video = scrub.querySelector('video');
  const timeLabel = document.getElementById('scrub-time');
  const cursor = document.getElementById('scrub-cursor');
  if (!video) return;
  let duration =
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : 9.07;

  const loadMeta = () => {
    if (Number.isFinite(video.duration) && video.duration > 0)
      duration = video.duration;
  };
  video.addEventListener('loadedmetadata', loadMeta);

  const showTime = () => {
    if (timeLabel) timeLabel.textContent = `${video.currentTime.toFixed(1)}s`;
  };
  const playIfIdle = () => {
    if (reduceMotion.matches) {
      video.pause();
      return;
    }
    void video.play().catch(() => undefined);
  };
  video.addEventListener('timeupdate', showTime);
  playIfIdle();

  const scrubTo = (clientX: number) => {
    const rect = scrub.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width);
    video.pause();
    video.currentTime = ratio * duration;
    if (cursor) cursor.style.left = `${ratio * 100}%`;
    scrub.classList.add('is-active');
    showTime();
  };
  scrub.addEventListener('pointermove', (event) => scrubTo(event.clientX));
  scrub.addEventListener('pointerenter', (event) => scrubTo(event.clientX));
  scrub.addEventListener('pointerdown', (event) => {
    scrub.setPointerCapture?.(event.pointerId);
    scrubTo(event.clientX);
  });
  scrub.addEventListener('pointerleave', () => {
    scrub.classList.remove('is-active');
    playIfIdle();
  });
  scrub.addEventListener('pointerup', () => playIfIdle());
}
initScrub();

/* ---------------- Tabs ---------------- */
function initTabs() {
  const tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.install-tabs [role="tab"]'),
  );
  if (tabs.length === 0) return;
  const activate = (tab: HTMLButtonElement, focus = false) => {
    tabs.forEach((other) => {
      const selected = other === tab;
      other.classList.toggle('is-active', selected);
      other.setAttribute('aria-selected', String(selected));
      other.tabIndex = selected ? 0 : -1;
      const panel = document.getElementById(
        other.getAttribute('aria-controls') ?? '',
      );
      if (panel) panel.hidden = !selected;
    });
    if (focus) tab.focus();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      if (
        event.key !== 'ArrowRight' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      )
        return;
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft')
        next = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      activate(tabs[next], true);
    });
  });
  activate(tabs[0]);
}
initTabs();

/* ---------------- Scroll progress, active nav, hero tilt ---------------- */
function initChrome() {
  const bar = document.getElementById('scroll-bar');
  let ticking = false;
  const update = () => {
    ticking = false;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? clamp(window.scrollY / max) : 0;
    if (bar) bar.style.transform = `scaleX(${p})`;
  };
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  update();

  const navLinks = Array.from(
    document.querySelectorAll<HTMLAnchorElement>('.site-nav a[data-nav]'),
  );
  const sections = navLinks
    .map((link) => document.getElementById(link.dataset.nav ?? ''))
    .filter((section): section is HTMLElement => Boolean(section));
  if (sections.length > 0 && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navLinks.forEach((link) =>
            link.classList.toggle(
              'is-active',
              link.dataset.nav === entry.target.id,
            ),
          );
        });
        const current = entries.find((entry) => entry.isIntersecting);
        if (current) {
          navLinks.forEach((link) =>
            link.classList.toggle(
              'is-active',
              link.dataset.nav === current.target.id,
            ),
          );
        }
      },
      { rootMargin: '-40% 0px -55% 0px', threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
  }

  const stage = document.querySelector<HTMLElement>('.hero-stage');
  const win = document.querySelector<HTMLElement>('.hero-window');
  if (stage && win && !reduceMotion.matches) {
    stage.addEventListener('pointermove', (event) => {
      if (reduceMotion.matches) return;
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      win.style.transform = `rotateX(${(-y * 2.4).toFixed(2)}deg) rotateY(${(x * 2.8).toFixed(2)}deg)`;
    });
    stage.addEventListener('pointerleave', () => {
      win.style.transform = '';
    });
  }
}
initChrome();

/* ---------------- YouTube film facade ---------------- */
function initFilm() {
  const facade = document.getElementById('film-facade');
  if (!facade) return;
  facade.addEventListener('click', () => {
    const id = facade.dataset.youtube;
    if (!id) return;
    const iframe = document.createElement('iframe');
    iframe.className = 'film-iframe';
    iframe.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
    iframe.title = 'Kdenlive MCP — Above the Horizon film';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.allowFullscreen = true;
    facade.replaceWith(iframe);
  });
}
initFilm();

/* ---------------- Downloads & release data ---------------- */
type OS = 'windows' | 'linux' | 'mac' | 'other';

function detectOS(): OS {
  const ua = navigator.userAgent;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ??
    navigator.platform ??
    '';
  const haystack = `${platform} ${ua}`.toLowerCase();
  if (haystack.includes('win')) return 'windows';
  if (
    haystack.includes('mac') ||
    haystack.includes('iphone') ||
    haystack.includes('ipad')
  )
    return 'mac';
  if (
    haystack.includes('linux') ||
    haystack.includes('x11') ||
    haystack.includes('cros')
  )
    return 'linux';
  return 'other';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function safeHref(url: string): string {
  return /^https:\/\//.test(url) ? url : '#';
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function platformIcon(os: OS): string {
  if (os === 'windows') return '#i-windows';
  if (os === 'linux') return '#i-linux';
  return '#i-download';
}

function renderRows(
  container: HTMLElement,
  assets: ReleaseAsset[],
  allAssets: ReleaseAsset[],
  os: OS,
  isRuntime = false,
) {
  container.replaceChildren();
  if (assets.length === 0) {
    container.append(
      el(
        'p',
        'dl-fallback',
        isRuntime
          ? 'This release does not include a runtime bundle — check the releases page.'
          : 'No downloadable assets found for this release yet. Check the releases page.',
      ),
    );
    return;
  }
  assets.forEach((asset) => {
    const lower = asset.name.toLowerCase();
    const platform: OS = lower.includes('windows')
      ? 'windows'
      : lower.includes('linux')
        ? 'linux'
        : 'other';
    const row = el('div', `dl-row${platform === os ? ' is-os' : ''}`);

    const info = el('div');
    const osLine = el('div', 'dl-os');
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'icon');
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', platformIcon(platform));
    icon.append(use);
    osLine.append(
      icon,
      el(
        'span',
        '',
        platform === 'windows'
          ? 'Windows x64'
          : platform === 'linux'
            ? 'Linux x64'
            : asset.name,
      ),
    );
    if (platform === os) osLine.append(el('span', 'os-tag', 'Your OS'));
    info.append(osLine, el('span', 'dl-file', asset.name));

    const actions = el('div', 'dl-actions');
    const link = el('a', 'btn btn-primary');
    link.href = safeHref(asset.url);
    link.rel = 'noopener';
    link.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#i-download" /></svg>';
    link.append(document.createTextNode('Download'));
    actions.append(link);

    const meta = el('div', 'dl-meta');
    const size = formatBytes(asset.size);
    if (size) meta.append(el('span', '', size));
    const sha = allAssets.find(
      (candidate) => candidate.name === `${asset.name}.sha256`,
    );
    if (sha) {
      const shaLink = el('a', '', 'sha256');
      shaLink.href = safeHref(sha.url);
      shaLink.rel = 'noopener';
      meta.append(shaLink);
    }
    const sig = allAssets.find(
      (candidate) => candidate.name === `${asset.name}.sigstore.json`,
    );
    if (sig) {
      const sigLink = el('a', '', 'signature');
      sigLink.href = safeHref(sig.url);
      sigLink.rel = 'noopener';
      meta.append(sigLink);
    }
    if (meta.childElementCount > 0) actions.append(meta);

    row.append(info, actions);
    container.append(row);
  });
}

function renderDownloads() {
  const release = typeof __RELEASE__ !== 'undefined' ? __RELEASE__ : null;
  if (!release) return;
  const assets = release.assets ?? [];
  const os = detectOS();

  const standard = assets.filter(
    (asset) =>
      /\.(zip|tar\.gz|tgz)$/i.test(asset.name) &&
      /(windows|linux)/i.test(asset.name) &&
      !/(runtime|self-contained|bundled)/i.test(asset.name),
  );
  const runtime = assets.filter(
    (asset) =>
      /\.(zip|tar\.gz|tgz)$/i.test(asset.name) &&
      /(windows|linux)/i.test(asset.name) &&
      /(runtime|self-contained|bundled)/i.test(asset.name),
  );

  const sortByOS = (list: ReleaseAsset[]) =>
    [...list].sort((a, b) => {
      const score = (name: string) => {
        const lower = name.toLowerCase();
        if (os === 'windows' && lower.includes('windows')) return 0;
        if (os === 'linux' && lower.includes('linux')) return 0;
        return 1;
      };
      return score(a.name) - score(b.name);
    });

  const standardContainer = document.getElementById('dl-standard-platforms');
  const runtimeContainer = document.getElementById('dl-runtime-platforms');
  const standardCard = document.getElementById('dl-standard');
  const osBadge = document.getElementById('os-badge');
  const runtimeBadge = document.getElementById('runtime-badge');

  if (standardContainer)
    renderRows(standardContainer, sortByOS(standard), assets, os);
  if (runtimeContainer)
    renderRows(runtimeContainer, sortByOS(runtime), assets, os, true);

  if (runtimeBadge) {
    runtimeBadge.textContent =
      runtime.length > 0
        ? 'Available · self-contained'
        : 'Runtime bundle in progress';
  }

  const hasOSAsset = (list: ReleaseAsset[]) =>
    list.some((a) =>
      a.name.toLowerCase().includes(os === 'mac' ? 'macos' : os),
    );
  if (standardCard && osBadge) {
    if (standard.length > 0 && hasOSAsset(standard)) {
      standardCard.classList.add('is-recommended');
      osBadge.textContent =
        os === 'windows'
          ? 'Recommended · Windows build'
          : os === 'linux'
            ? 'Recommended · Linux build'
            : 'Recommended';
    } else if (os === 'mac') {
      osBadge.textContent = 'Linux & Windows builds';
    } else {
      osBadge.textContent = 'Standard build';
    }
  }

  const releaseLink = document.getElementById(
    'release-link',
  ) as HTMLAnchorElement | null;
  const releaseLink2 = document.getElementById(
    'release-link-2',
  ) as HTMLAnchorElement | null;
  const releaseMeta = document.getElementById('release-meta');
  if (releaseLink) {
    releaseLink.textContent = release.tag;
    releaseLink.href = safeHref(release.url);
  }
  if (releaseLink2) releaseLink2.href = safeHref(release.url);
  if (releaseMeta) {
    const date = release.publishedAt ? new Date(release.publishedAt) : null;
    if (date && !Number.isNaN(date.getTime())) {
      releaseMeta.textContent = `· ${date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`;
    }
  }
}
renderDownloads();
