import { AudioFXEngine } from './audio-fx.js';
import { MusicVisualizer, parseLrc } from './visualizer.js';
import { buildCatalogFromFiles, filesFromDropEvent } from './local-loader.js';

const els = {
  sourcePill: document.getElementById('source-pill'),
  folderInput: document.getElementById('folder-input'),
  filesInput: document.getElementById('files-input'),
  rescanBtn: document.getElementById('rescan-btn'),
  crtBtn: document.getElementById('crt-btn'),
  fsBtn: document.getElementById('fs-btn'),
  stageFsBtn: document.getElementById('stage-fs-btn'),
  stylePads: document.getElementById('style-pads'),
  typeChips: document.querySelectorAll('.chip[data-type]'),
  screenViewport: document.getElementById('screen-viewport'),
  screenEmpty: document.getElementById('screen-empty'),
  vizCanvas: document.getElementById('viz-canvas'),
  htmlStage: document.getElementById('html-stage'),
  hudMode: document.getElementById('hud-mode'),
  hudBpm: document.getElementById('hud-bpm'),
  npTitle: document.getElementById('np-title'),
  npSub: document.getElementById('np-sub'),
  npTime: document.getElementById('np-time'),
  scrub: document.getElementById('scrub'),
  prevBtn: document.getElementById('prev-btn'),
  playBtn: document.getElementById('play-btn'),
  nextBtn: document.getElementById('next-btn'),
  restartBtn: document.getElementById('restart-btn'),
  shuffleBtn: document.getElementById('shuffle-btn'),
  autodjBtn: document.getElementById('autodj-btn'),
  shareTrackBtn: document.getElementById('share-track-btn'),
  vizSelect: document.getElementById('viz-select'),
  shareCollectionBtn: document.getElementById('share-collection-btn'),
  clearMixBtn: document.getElementById('clear-mix-btn'),
  collectionBanner: document.getElementById('collection-banner'),
  collectionBannerText: document.getElementById('collection-banner-text'),
  exitCollectionBtn: document.getElementById('exit-collection-btn'),
  toast: document.getElementById('toast'),
  fxRack: document.getElementById('fx-rack'),
  fxFilter: document.getElementById('fx-filter'),
  fxFilterVal: document.getElementById('fx-filter-val'),
  fxDrive: document.getElementById('fx-drive'),
  fxDriveVal: document.getElementById('fx-drive-val'),
  fxSpeed: document.getElementById('fx-speed'),
  fxSpeedVal: document.getElementById('fx-speed-val'),
  fxVol: document.getElementById('fx-vol'),
  fxVolVal: document.getElementById('fx-vol-val'),
  vuBars: Array.from(document.querySelectorAll('#vu-meter span')),
  rackCount: document.getElementById('rack-count'),
  searchInput: document.getElementById('search-input'),
  trackList: document.getElementById('track-list'),
  dropOverlay: document.getElementById('drop-overlay'),
  audio: document.getElementById('audio-el'),
};

const state = {
  catalog: { source: 'repo', styles: [], tracks: [] },
  selectedStyle: 'all',
  selectedType: 'all',
  search: '',
  mixIds: new Set(),
  sharedCollectionIds: null,
  currentTrack: null,
  isPlaying: false,
  shuffle: false,
  autoDj: true,
  scrubbing: false,
  htmlEndedFired: false,
  htmlBridgeReady: false,
  htmlPlaying: false,
  htmlTime: 0,
  htmlDuration: 0,
};

const fx = new AudioFXEngine(els.audio);
const viz = new MusicVisualizer(els.vizCanvas);

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
}

async function copyShareUrl(url, message) {
  try {
    await navigator.clipboard.writeText(url);
    showToast(message);
  } catch {
    const input = document.createElement('input');
    input.value = url;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    input.remove();
    showToast(message);
  }
}

function buildBaseUrl() {
  return `${location.origin}${location.pathname}`;
}

function syncUrlState() {
  if (state.currentTrack?.isLocalBlob || state.catalog.source === 'local-folder') return;
  const params = new URLSearchParams();
  if (state.sharedCollectionIds?.length) {
    params.set('collection', state.sharedCollectionIds.join(','));
  } else if (state.selectedStyle !== 'all') {
    params.set('style', state.selectedStyle);
  }
  if (state.selectedType !== 'all') params.set('type', state.selectedType);
  if (state.currentTrack?.id) params.set('track', state.currentTrack.id);
  const qs = params.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

function shareSingleTrack(track) {
  if (!track) {
    showToast('Selecciona una canción primero');
    return;
  }
  if (track.isLocalBlob) {
    showToast('Track local: súbelo a tracks/ para compartirlo por link');
    return;
  }
  const params = new URLSearchParams({ track: track.id });
  copyShareUrl(`${buildBaseUrl()}?${params.toString()}`, `Link de "${track.title}" copiado`);
}

function shareCollection() {
  const list = filteredTracks();
  const hasLocalOnly = list.some((t) => t.isLocalBlob);
  if (hasLocalOnly || state.catalog.source === 'local-folder') {
    showToast('Carpeta local: sube los tracks a tracks/ para compartir colección');
    return;
  }

  const params = new URLSearchParams();
  if (state.mixIds.size > 0) {
    params.set('collection', Array.from(state.mixIds).join(','));
    copyShareUrl(`${buildBaseUrl()}?${params.toString()}`, `Mix de ${state.mixIds.size} track(s) copiado`);
    return;
  }
  if (state.sharedCollectionIds?.length) {
    params.set('collection', state.sharedCollectionIds.join(','));
    copyShareUrl(`${buildBaseUrl()}?${params.toString()}`, `Colección de ${state.sharedCollectionIds.length} track(s) copiada`);
    return;
  }
  if (state.search.trim()) {
    if (!list.length) {
      showToast('No hay tracks en el filtro actual');
      return;
    }
    params.set('collection', list.map((t) => t.id).join(','));
    copyShareUrl(`${buildBaseUrl()}?${params.toString()}`, `Colección filtrada (${list.length}) copiada`);
    return;
  }
  if (state.selectedStyle !== 'all') params.set('style', state.selectedStyle);
  if (state.selectedType !== 'all') params.set('type', state.selectedType);
  const qs = params.toString();
  const url = qs ? `${buildBaseUrl()}?${qs}` : buildBaseUrl();
  const label = qs ? `Colección "${state.selectedStyle}" copiada` : 'Link de la colección completa copiado';
  copyShareUrl(url, label);
}

function updateShareUi() {
  const count = state.mixIds.size;
  els.shareCollectionBtn.textContent = count > 0 ? `📦 Compartir mix (${count})` : '📦 Compartir colección';
  els.shareCollectionBtn.classList.toggle('has-mix', count > 0);
  els.clearMixBtn.classList.toggle('hidden', count === 0);

  if (state.sharedCollectionIds?.length) {
    els.collectionBannerText.textContent = `COLECCIÓN COMPARTIDA (${state.sharedCollectionIds.length})`;
    els.collectionBanner.classList.remove('hidden');
  } else {
    els.collectionBanner.classList.add('hidden');
  }
}

function filteredTracks() {
  const q = state.search.trim().toLowerCase();
  let pool = state.catalog.tracks;
  if (state.sharedCollectionIds?.length) {
    const order = new Map(state.sharedCollectionIds.map((id, i) => [id, i]));
    pool = pool
      .filter((t) => order.has(t.id))
      .sort((a, b) => order.get(a.id) - order.get(b.id));
  }
  return pool.filter((t) => {
    if (state.selectedStyle !== 'all' && t.style !== state.selectedStyle) return false;
    if (state.selectedType !== 'all' && t.type !== state.selectedType) return false;
    if (q) {
      const hay = `${t.title} ${t.artist} ${t.styleLabel} ${t.type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderStylePads() {
  const tracks = state.catalog.tracks;
  const pads = [{ id: 'all', label: 'ALL STYLES', count: tracks.length }, ...state.catalog.styles];
  els.stylePads.innerHTML = '';

  for (const pad of pads) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `style-pad${state.selectedStyle === pad.id ? ' active' : ''}`;
    btn.innerHTML = `
      <span class="pad-led"></span>
      <span>${pad.label}</span>
      <span class="pad-count">${pad.count}</span>
    `;
    btn.addEventListener('click', () => {
      state.selectedStyle = pad.id;
      renderStylePads();
      renderTrackList();
      syncUrlState();
    });
    els.stylePads.appendChild(btn);
  }
}

function renderTrackList() {
  const list = filteredTracks();
  els.rackCount.textContent = `${list.length} track${list.length === 1 ? '' : 's'}`;
  els.trackList.innerHTML = '';

  if (list.length === 0) {
    const li = document.createElement('li');
    li.className = 'track-sub';
    li.style.padding = '16px';
    li.textContent = 'No hay tracks en este filtro. Carga una carpeta o arrastra MP3 / HTML.';
    els.trackList.appendChild(li);
    return;
  }

  for (const track of list) {
    const inMix = state.mixIds.has(track.id);
    const li = document.createElement('li');
    li.className = `track-item${state.currentTrack?.id === track.id ? ' active' : ''}`;
    li.innerHTML = `
      <span class="track-badge ${track.type === 'html' ? 'badge-html' : 'badge-mp3'}">${track.type}</span>
      <div class="track-info">
        <div class="track-title"></div>
        <div class="track-sub"></div>
      </div>
      <div class="track-actions">
        <span class="track-style"></span>
        <button class="track-mini-btn mix-btn${inMix ? ' selected' : ''}" type="button" title="${inMix ? 'Quitar del mix' : 'Agregar al mix para compartir'}">${inMix ? '✓' : '＋'}</button>
        <button class="track-mini-btn share-btn" type="button" title="Compartir este track">🔗</button>
      </div>
    `;
    li.querySelector('.track-title').textContent = track.title;
    li.querySelector('.track-sub').textContent = track.bpm ? `${track.artist} · ${track.bpm} BPM` : track.artist;
    li.querySelector('.track-style').textContent = track.styleLabel || track.style;
    li.querySelector('.mix-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.mixIds.has(track.id)) state.mixIds.delete(track.id);
      else state.mixIds.add(track.id);
      updateShareUi();
      renderTrackList();
    });
    li.querySelector('.share-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      shareSingleTrack(track);
    });
    li.addEventListener('click', () => selectTrack(track, true));
    els.trackList.appendChild(li);
  }
  updateShareUi();
}

function updateTransportUi() {
  const playing = state.currentTrack?.type === 'html' ? state.htmlPlaying : !els.audio.paused;
  state.isPlaying = playing;
  els.playBtn.textContent = playing ? '⏸' : '▶';

  if (state.currentTrack?.type === 'html') {
    els.npTime.textContent = `${formatTime(state.htmlTime)} / ${formatTime(state.htmlDuration)}`;
    if (!state.scrubbing && state.htmlDuration > 0) {
      els.scrub.max = state.htmlDuration;
      els.scrub.value = state.htmlTime;
    }
  } else {
    const cur = els.audio.currentTime || 0;
    const dur = els.audio.duration || 0;
    els.npTime.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    if (!state.scrubbing && dur > 0) {
      els.scrub.max = dur;
      els.scrub.value = cur;
    }
  }
}

async function loadLyricsForTrack(track) {
  try {
    if (track.lrcFile) {
      return parseLrc(await track.lrcFile.text());
    }
    if (track.lrcSrc) {
      const res = await fetch(track.lrcSrc);
      if (res.ok) return parseLrc(await res.text());
    }
  } catch {
    // Ignore missing/invalid LRC
  }
  return [];
}

function dispatchIframeKey(key) {
  try {
    const win = els.htmlStage.contentWindow;
    if (!win) return false;
    win.focus();
    win.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return true;
  } catch {
    return false;
  }
}

function sendHtmlCommand(command, payload = {}) {
  try {
    els.htmlStage.contentWindow?.postMessage({ type: `mm:${command}`, ...payload }, '*');
  } catch {
    // Cross-origin fallback ignored
  }
}

async function selectTrack(track, autoPlay = true) {
  state.currentTrack = track;
  state.htmlEndedFired = false;
  state.htmlBridgeReady = false;
  state.htmlPlaying = false;
  state.htmlTime = 0;
  state.htmlDuration = 0;

  els.screenEmpty.classList.add('hidden');
  els.npTitle.textContent = track.title;
  els.npSub.textContent = `${track.artist} · ${track.styleLabel || track.style}`;
  if (track.bpm) {
    els.hudBpm.textContent = `${track.bpm} BPM`;
    els.hudBpm.classList.remove('hidden');
  } else {
    els.hudBpm.classList.add('hidden');
  }

  renderTrackList();
  syncUrlState();

  if (track.type === 'html') {
    els.audio.pause();
    els.audio.removeAttribute('src');
    els.vizCanvas.classList.add('hidden');
    els.htmlStage.classList.remove('hidden');
    els.fxRack.classList.add('disabled');
    els.hudMode.textContent = 'HTML · INTERACTIVE STAGE';

    let targetSrc = track.src;
    if (track.audioSrc && !track.isLocalBlob) {
      const sep = targetSrc.includes('?') ? '&' : '?';
      targetSrc = `${targetSrc}${sep}audio=${encodeURIComponent(track.audioSrc)}`;
    }
    els.htmlStage.src = targetSrc;
    els.htmlStage.onload = () => {
      if (!autoPlay) return;
      // Trigger start for both mm-bridge HTMLs and standalone ones like Full Stack Cowboy
      sendHtmlCommand('play');
      try {
        const doc = els.htmlStage.contentDocument;
        const playOverlay = doc?.getElementById('play');
        if (playOverlay) playOverlay.click();
        else dispatchIframeKey(' ');
        state.htmlPlaying = true;
      } catch {
        // Cross-origin iframe
      }
      updateTransportUi();
    };
  } else {
    els.htmlStage.classList.add('hidden');
    els.htmlStage.src = 'about:blank';
    els.vizCanvas.classList.remove('hidden');
    els.fxRack.classList.remove('disabled');
    els.hudMode.textContent = 'MP3 · WEB AUDIO';

    const lyrics = await loadLyricsForTrack(track);
    viz.setTrack(track, lyrics);

    els.audio.src = track.src;
    els.audio.load();
    if (autoPlay) {
      fx.ensureContext();
      els.audio.play().catch(() => {});
    }
  }
  updateTransportUi();
}

function togglePlay() {
  if (!state.currentTrack) {
    const first = filteredTracks()[0];
    if (first) selectTrack(first, true);
    return;
  }

  if (state.currentTrack.type === 'html') {
    sendHtmlCommand(state.htmlPlaying ? 'pause' : 'play');
    dispatchIframeKey(' ');
    state.htmlPlaying = !state.htmlPlaying;
    updateTransportUi();
    return;
  }

  fx.ensureContext();
  if (els.audio.paused) els.audio.play().catch(() => {});
  else els.audio.pause();
  updateTransportUi();
}

function restartTrack() {
  if (!state.currentTrack) return;
  if (state.currentTrack.type === 'html') {
    sendHtmlCommand('restart');
    dispatchIframeKey('r');
    state.htmlPlaying = true;
    state.htmlEndedFired = false;
  } else {
    els.audio.currentTime = 0;
    fx.ensureContext();
    els.audio.play().catch(() => {});
  }
  updateTransportUi();
}

function stepTrack(delta) {
  const list = filteredTracks();
  if (!list.length) return;
  if (state.shuffle && list.length > 1) {
    const candidates = list.filter((t) => t.id !== state.currentTrack?.id);
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    selectTrack(pick, true);
    return;
  }
  const idx = list.findIndex((t) => t.id === state.currentTrack?.id);
  const nextIdx = idx < 0 ? 0 : (idx + delta + list.length) % list.length;
  selectTrack(list[nextIdx], true);
}

function pollSameOriginHtmlState() {
  if (state.currentTrack?.type !== 'html' || state.htmlBridgeReady) return;
  try {
    const doc = els.htmlStage.contentDocument;
    if (!doc) return;
    const tc = doc.getElementById('tc');
    if (!tc) return;
    const text = tc.textContent || '';
    const match = text.match(/(\d+:\d+)\s*\/\s*(\d+:\d+)/);
    if (match) {
      const parseMmSs = (s) => {
        const [m, sec] = s.split(':').map(Number);
        return m * 60 + sec;
      };
      state.htmlTime = parseMmSs(match[1]);
      state.htmlDuration = parseMmSs(match[2]);
    }
    const playEl = doc.getElementById('play');
    if (playEl && !playEl.classList.contains('gone')) {
      state.htmlPlaying = false;
    }
    if (/\bend\b/i.test(text) && !state.htmlEndedFired) {
      state.htmlEndedFired = true;
      state.htmlPlaying = false;
      if (state.autoDj) stepTrack(1);
    }
  } catch {
    // Ignore cross-origin
  }
}

function updateVuMeter(level) {
  const litCount = Math.round(Math.min(1, level * 2.8) * els.vuBars.length);
  els.vuBars.forEach((bar, idx) => {
    bar.className = '';
    if (idx < litCount) {
      if (idx >= 10) bar.className = 'lit-red';
      else if (idx >= 7) bar.className = 'lit-amber';
      else bar.className = 'lit-green';
    }
  });
}

function tick() {
  if (state.currentTrack?.type === 'mp3') {
    const sample = fx.sample();
    viz.render(sample, els.audio.currentTime || 0, !els.audio.paused);
    updateVuMeter(els.audio.paused ? 0 : sample.level);
  } else {
    pollSameOriginHtmlState();
    updateVuMeter(0);
  }
  updateTransportUi();
  requestAnimationFrame(tick);
}

function applyInitialUrlParams() {
  const params = new URLSearchParams(location.search);
  const collectionParam = params.get('collection');
  const styleParam = params.get('style');
  const typeParam = params.get('type');
  const trackParam = params.get('track');

  if (collectionParam) {
    const ids = collectionParam.split(',').map((s) => s.trim()).filter(Boolean);
    if (ids.length) state.sharedCollectionIds = ids;
  }
  if (styleParam && state.catalog.styles.some((s) => s.id === styleParam)) {
    state.selectedStyle = styleParam;
  }
  if (typeParam && ['all', 'html', 'mp3'].includes(typeParam)) {
    state.selectedType = typeParam;
    els.typeChips.forEach((c) => c.classList.toggle('active', c.dataset.type === typeParam));
  }

  renderStylePads();
  renderTrackList();

  const pool = filteredTracks();
  const target = trackParam
    ? state.catalog.tracks.find((t) => t.id === trackParam)
    : (state.sharedCollectionIds || styleParam ? pool[0] : null);
  if (target) {
    selectTrack(target, false);
  }
}

async function loadRepoCatalog(applyParams = false) {
  try {
    const res = await fetch(`tracks.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('tracks.json missing');
    const data = await res.json();
    state.catalog = data;
    state.selectedStyle = 'all';
    els.sourcePill.textContent = `REPO: tracks/ (${data.tracks.length})`;
    if (applyParams) {
      applyInitialUrlParams();
    } else {
      renderStylePads();
      renderTrackList();
    }
  } catch {
    els.sourcePill.textContent = 'SIN tracks.json (carga carpeta local)';
    renderStylePads();
    renderTrackList();
  }
}

async function loadLocalFiles(files, label) {
  const catalog = await buildCatalogFromFiles(files);
  if (!catalog.tracks.length) return;
  state.catalog = catalog;
  state.selectedStyle = 'all';
  state.sharedCollectionIds = null;
  state.mixIds.clear();
  els.sourcePill.textContent = `${label} (${catalog.tracks.length})`;
  renderStylePads();
  renderTrackList();
  selectTrack(catalog.tracks[0], true);
}

// Event bindings
els.folderInput.addEventListener('change', (e) => loadLocalFiles(e.target.files, 'LOCAL FOLDER'));
els.filesInput.addEventListener('change', (e) => loadLocalFiles(e.target.files, 'LOCAL FILES'));
els.rescanBtn.addEventListener('click', () => loadRepoCatalog(false));
els.shareTrackBtn.addEventListener('click', () => shareSingleTrack(state.currentTrack));
els.shareCollectionBtn.addEventListener('click', shareCollection);
els.clearMixBtn.addEventListener('click', () => {
  state.mixIds.clear();
  updateShareUi();
  renderTrackList();
});
els.exitCollectionBtn.addEventListener('click', () => {
  state.sharedCollectionIds = null;
  renderTrackList();
  syncUrlState();
});

els.crtBtn.addEventListener('click', () => {
  const enabled = els.screenViewport.classList.toggle('crt-enabled');
  els.crtBtn.setAttribute('aria-pressed', String(enabled));
});

function toggleFullscreen() {
  const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
  if (fsEl) {
    (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  } else {
    const target = els.screenViewport;
    (target.requestFullscreen || target.webkitRequestFullscreen)?.call(target);
  }
}

function syncFullscreenUi() {
  const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const label = isFs ? '✕ Salir Full' : '⛶ Fullscreen';
  els.fsBtn.textContent = label;
  els.fsBtn.setAttribute('aria-pressed', String(isFs));
  els.stageFsBtn.textContent = label;
}

els.fsBtn.addEventListener('click', toggleFullscreen);
els.stageFsBtn.addEventListener('click', toggleFullscreen);
els.vizCanvas.addEventListener('dblclick', toggleFullscreen);
document.addEventListener('fullscreenchange', syncFullscreenUi);
document.addEventListener('webkitfullscreenchange', syncFullscreenUi);

els.typeChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    els.typeChips.forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.selectedType = chip.dataset.type;
    renderTrackList();
    syncUrlState();
  });
});

els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderTrackList();
});

els.playBtn.addEventListener('click', togglePlay);
els.prevBtn.addEventListener('click', () => stepTrack(-1));
els.nextBtn.addEventListener('click', () => stepTrack(1));
els.restartBtn.addEventListener('click', restartTrack);

els.shuffleBtn.addEventListener('click', () => {
  state.shuffle = !state.shuffle;
  els.shuffleBtn.classList.toggle('active', state.shuffle);
  els.shuffleBtn.setAttribute('aria-pressed', String(state.shuffle));
});

els.autodjBtn.addEventListener('click', () => {
  state.autoDj = !state.autoDj;
  els.autodjBtn.classList.toggle('active', state.autoDj);
  els.autodjBtn.setAttribute('aria-pressed', String(state.autoDj));
});

els.vizSelect.addEventListener('change', (e) => viz.setMode(e.target.value));

els.scrub.addEventListener('input', () => { state.scrubbing = true; });
els.scrub.addEventListener('change', () => {
  const target = Number(els.scrub.value);
  if (state.currentTrack?.type === 'html') {
    sendHtmlCommand('seek', { time: target });
  } else if (Number.isFinite(target)) {
    els.audio.currentTime = target;
  }
  state.scrubbing = false;
});

els.audio.addEventListener('ended', () => {
  if (state.autoDj) stepTrack(1);
});

// FX knobs
els.fxFilter.addEventListener('input', () => {
  const v = Number(els.fxFilter.value);
  fx.setToneFilter(v);
  els.fxFilterVal.textContent = Math.abs(v) < 5 ? 'FLAT' : v < 0 ? `LP ${Math.abs(v)}%` : `HP ${v}%`;
});

els.fxDrive.addEventListener('input', () => {
  const v = Number(els.fxDrive.value);
  fx.setWarmth(v);
  els.fxDriveVal.textContent = `${v}%`;
});

els.fxSpeed.addEventListener('input', () => {
  const v = Number(els.fxSpeed.value);
  fx.setSpeed(v);
  els.fxSpeedVal.textContent = `${v.toFixed(2)}x`;
});

els.fxVol.addEventListener('input', () => {
  const v = Number(els.fxVol.value);
  fx.setVolume(v);
  els.fxVolVal.textContent = `${Math.round(v * 100)}%`;
});

// Optional postMessage bridge for custom HTML tracks
window.addEventListener('message', (e) => {
  const data = e.data;
  if (!data || typeof data.type !== 'string' || !data.type.startsWith('mm:')) return;
  if (data.type === 'mm:ready') state.htmlBridgeReady = true;
  if (data.type === 'mm:state') {
    state.htmlBridgeReady = true;
    if (typeof data.playing === 'boolean') state.htmlPlaying = data.playing;
    if (typeof data.currentTime === 'number') state.htmlTime = data.currentTime;
    if (typeof data.duration === 'number') state.htmlDuration = data.duration;
  }
  if (data.type === 'mm:ended' && state.autoDj && !state.htmlEndedFired) {
    state.htmlEndedFired = true;
    stepTrack(1);
  }
});

// Drag & Drop support (files or whole folders)
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth += 1;
  els.dropOverlay.classList.remove('hidden');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) els.dropOverlay.classList.add('hidden');
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  els.dropOverlay.classList.add('hidden');
  const files = await filesFromDropEvent(e.dataTransfer);
  await loadLocalFiles(files, 'DROPPED');
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePlay(); }
  else if (k === 'f') toggleFullscreen();
  else if (k === 'n') stepTrack(1);
  else if (k === 'p') stepTrack(-1);
  else if (k === 'r') restartTrack();
});

loadRepoCatalog(true);
requestAnimationFrame(tick);
