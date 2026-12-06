// Kyst: the Norwegian coast, right now.

import { POINTS, TOWNS } from './places.js';
import { loadForecasts, fromSnapshot, sample, forecastEnd } from './weather.js';
import { makeProjection, buildShapes, landMask, drawBase } from './map.js';
import { windGrid, createFlow } from './flow.js';
import { loadAurora, makeAurora, auroraField, bestAurora } from './aurora.js';
import { renderPanel } from './panel.js';
import { initLang, setLang, getLang, t, clock, dayClock } from './i18n.js';

const $ = (id) => document.getElementById(id);
const base = $('base'), skyC = $('sky'), trailC = $('trail'), fxC = $('fx');
const labelsEl = $('labels'), panelEl = $('panel');
const slider = $('time'), timeLabel = $('timeLabel'), playBtn = $('play');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const HOUR = 3600000;

const state = {
  coast: null,
  forecasts: new Map(),
  start: Math.floor(Date.now() / HOUR) * HOUR, // slider zero, on the hour
  offset: 0,                                   // hours ahead; 0 follows the clock
  maxHours: 48,
  selected: null,
  view: null,
  zoom: { k: 1, x: 0, y: 0 },
  playing: null,
  aurora: null,  // NOAA's aurora forecast, or null
  relief: null,  // shaded relief image, once loaded
  lights: null,  // [[lon, lat, population]] for the lights at night
};

const flow = createFlow(trailC, fxC, skyC);

// With live data the clock is real time; with the saved snapshot it stays at
// the snapshot's first hour.
const clockNow = () => (state.snapshotAt || Date.now());
const shownTime = () => (state.offset === 0 ? clockNow() : state.start + state.offset * HOUR);

function layout() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of [base, skyC, trailC, fxC]) {
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    c.style.width = w + 'px'; c.style.height = h + 'px';
  }
  const wide = w >= 900;
  const pad = wide
    ? { left: 24, right: state.selected ? 440 : 24, top: 28, bottom: 96 }
    : { left: 10, right: 10, top: 132, bottom: 112 };
  state.view = { w, h, dpr, pad };
  clampZoom();
  reproject();
}

// Zoom and pan: screen = zoom.x + zoom.k * (fitted map).
function clampZoom() {
  const z = state.zoom, { w, h } = state.view;
  z.k = Math.max(1, Math.min(6, z.k));
  z.x = Math.max(w - w * z.k, Math.min(0, z.x));
  z.y = Math.max(h - h * z.k, Math.min(0, z.y));
  document.body.classList.toggle('is-zoomed', z.k > 1.01);
}

function reproject() {
  const v = state.view;
  v.proj = makeProjection(v.w, v.h, v.pad, state.zoom);
  v.shapes = buildShapes(state.coast, v.proj);
  v.mask = null; // built when the wind needs it, not on every gesture frame
}

function conditionsAt(time) {
  return POINTS.map((p) => ({ ...p, now: sample(state.forecasts.get(p.id), time) }));
}

const deg = (x) => `${Math.round(x) === 0 ? 0 : Math.round(x)}°`.replace('-', '−');

// `quick` is for gesture frames: map and labels only, the wind waits.
function render(quick) {
  const v = state.view;
  const time = shownTime();
  const conditions = conditionsAt(time);
  const light = drawBase(base, v.dpr, v.shapes, v.proj, time, conditions, { arctic: t('arctic') },
    { relief: state.relief, lights: state.lights, zoomK: state.zoom.k });
  if (!quick) updateFacts(conditions, time); // first, so labels can keep clear of it
  placeLabels(conditions, v.proj);
  if (quick) { flow.clear(); return; }
  if (!v.mask) v.mask = landMask(v.shapes, v.proj);
  const viewKey = `${v.w}x${v.h}@${v.dpr}:${state.zoom.k},${state.zoom.x},${state.zoom.y}`;
  const scene = { w: v.w, h: v.h, dpr: v.dpr, proj: v.proj, mask: v.mask, light, conditions,
    wind: windGrid(v.proj, conditions), viewKey,
    aurora: auroraField(v.proj, state.aurora, light, conditions, time) };
  flow.setScene(scene);
  if (reduceMotion.matches) flow.still(); else flow.start();
  updateTimeLabel(time);
  if (state.selected) openPanel(state.selected, false);
}

// Town labels as buttons; lower rank wins where they would overlap. A town
// whose name doesn't fit keeps a small dot that can still be clicked, and
// shows its name on hover. Labels stay clear of the page's own controls.
const labelButtons = new Map();
function placeLabels(conditions, proj) {
  const byId = new Map(conditions.map((c) => [c.id, c]));
  const taken = [];
  for (const el of document.querySelectorAll('.masthead .wordmark, .masthead .tagline, .masthead .clock, .facts, .legend, .corner, .timebar, .credit')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.height && getComputedStyle(el).display !== 'none') taken.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
  }
  const order = [...TOWNS].sort((a, b) => a.rank - b.rank || a.lat - b.lat);
  const small = state.view.w < 600;
  for (const town of order) {
    let b = labelButtons.get(town.id);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'town';
      b.innerHTML = '<span class="dot"></span><span class="name"></span><span class="temp"></span>';
      b.querySelector('.name').textContent = town.name;
      b.addEventListener('click', () => openPanel(town.id, true));
      labelsEl.appendChild(b);
      labelButtons.set(town.id, b);
    }
    const c = byId.get(town.id);
    const [x, y] = proj.project(town.lon, town.lat);
    const temp = c.now ? deg(c.now.temp) : '';
    b.querySelector('.temp').textContent = temp;
    b.setAttribute('aria-label', temp ? `${town.name} ${temp}` : town.name);
    b.classList.toggle('is-selected', state.selected === town.id);
    // The dot sits on the town; the text runs right, or left if right is taken.
    b.hidden = false;
    b.classList.remove('flip', 'is-dot');
    const bw = b.offsetWidth, bh = 22;
    const right = { x0: x - 6, y0: y - bh / 2, x1: x - 6 + bw, y1: y + bh / 2 };
    const left = { x0: x + 6 - bw, y0: right.y0, x1: x + 6, y1: right.y1 };
    const dot = { x0: x - 4.5, y0: y - 4.5, x1: x + 4.5, y1: y + 4.5 };
    const inView = (box) => box.x0 >= 0 && box.x1 <= state.view.w && box.y0 >= 0 && box.y1 <= state.view.h;
    const fits = (box) => inView(box) &&
      !taken.some((r) => box.x0 < r.x1 && box.x1 > r.x0 && box.y0 < r.y1 && box.y1 > r.y0);
    const keep = state.selected === town.id;
    const crowded = small && state.zoom.k < 2 && town.rank > 2;
    let box = crowded ? null : fits(right) ? right : fits(left) ? left : null;
    if (!box && keep) box = right;
    const asDot = !box && fits(dot);
    if (asDot) box = dot;
    const flip = box === left;
    b.classList.toggle('flip', flip);
    b.classList.toggle('is-dot', asDot);
    b.title = asDot ? (temp ? `${town.name} ${temp}` : town.name) : '';
    b.style.transform = `translate(${Math.round(flip ? x + 6 - bw : x - 6)}px, ${Math.round(y - 11)}px)`;
    b.hidden = !box;
    if (box) taken.push(box);
  }
}

function updateFacts(conditions, time) {
  const towns = conditions.filter((c) => !c.sea && c.now);
  const el = $('facts');
  if (!towns.length) return;
  const by = (f) => towns.reduce((a, b) => (f(b) > f(a) ? b : a));
  const windy = by((c) => c.now.wind), warm = by((c) => c.now.temp), cold = by((c) => -c.now.temp);
  const facts = [
    [t('windiest'), windy, `${Math.round(windy.now.wind)} ${t('ms')}`],
    [t('warmest'), warm, deg(warm.now.temp)],
    [t('coldest'), cold, deg(cold.now.temp)],
  ];
  const aurora = bestAurora(state.aurora, towns, time);
  if (aurora) facts.unshift([t('aurora'), aurora.town, `${Math.round(aurora.value)} %`, 'is-aurora']);
  el.innerHTML = '';
  for (const [label, c, value, extra] of facts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fact' + (extra ? ' ' + extra : '');
    b.innerHTML = '<span class="k"></span><span class="v"></span>';
    b.querySelector('.k').textContent = label;
    b.querySelector('.v').textContent = `${c.name} ${value}`;
    b.addEventListener('click', () => openPanel(c.id, true));
    el.appendChild(b);
  }
}

function updateTimeLabel(time) {
  $('tagline').textContent = state.snapshotAt ? t('snapshot', dayClock(state.snapshotAt))
    : state.offset === 0 ? t('tagline') : t('inHours', state.offset);
  $('clock').textContent = dayClock(time);
  timeLabel.textContent = state.offset === 0 && !state.snapshotAt ? `${t('now')} · ${clock(time)}` : dayClock(time);
  slider.setAttribute('aria-valuetext', timeLabel.textContent);
}

function openPanel(id, fromClick) {
  const town = TOWNS.find((x) => x.id === id);
  const series = state.forecasts.get(id);
  if (!town || !series) return;
  const changed = state.selected !== id;
  state.selected = id;
  // On wide screens the map moves over to make room; render() fills the panel.
  if (changed && panelEl.hidden && state.view.w >= 900) {
    panelEl.hidden = false;
    document.body.classList.add('has-panel');
    layout(); render();
    if (fromClick) panelEl.querySelector('.panel-close').focus({ preventScroll: true });
    return;
  }
  panelEl.hidden = false;
  document.body.classList.add('has-panel');
  renderPanel(panelEl, {
    town, series, start: state.start, hours: state.maxHours, shown: shownTime(),
    onPick: (hours) => setOffset(hours),
    onClose: closePanel,
  });
  if (fromClick && changed) {
    for (const [tid, b] of labelButtons) b.classList.toggle('is-selected', tid === id);
    panelEl.querySelector('.panel-close').focus({ preventScroll: true });
  }
}

function closePanel() {
  const was = state.selected;
  state.selected = null;
  panelEl.hidden = true;
  document.body.classList.remove('has-panel');
  if (state.view.w >= 900) { layout(); render(); }
  for (const b of labelButtons.values()) b.classList.remove('is-selected');
  const b = labelButtons.get(was);
  if (b && !b.hidden) b.focus({ preventScroll: true });
}

function setOffset(hours) {
  state.offset = Math.max(0, Math.min(state.maxHours, hours));
  slider.value = String(state.offset);
  render();
}

function togglePlay(force) {
  const play = force !== undefined ? force : !state.playing;
  if (state.playing) { clearInterval(state.playing); state.playing = null; }
  if (play) {
    if (state.offset >= state.maxHours) setOffset(0);
    state.playing = setInterval(() => {
      if (state.offset >= state.maxHours) { togglePlay(false); return; }
      setOffset(state.offset + 1);
    }, 420);
  }
  playBtn.classList.toggle('is-playing', !!state.playing);
  playBtn.setAttribute('aria-label', state.playing ? t('pause') : t('play'));
  playBtn.title = playBtn.getAttribute('aria-label');
}

function applyLang() {
  const lang = getLang();
  document.documentElement.lang = lang === 'en' ? 'en' : 'nb';
  document.title = t('title');
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
  $('lang').textContent = lang === 'en' ? 'NO' : 'EN';
  $('lang').setAttribute('aria-label', lang === 'en' ? 'Vis på norsk' : 'View in English');
  playBtn.setAttribute('aria-label', state.playing ? t('pause') : t('play'));
  playBtn.title = playBtn.getAttribute('aria-label');
  if (state.view && state.forecasts.size) render();
}

// Drag to pan; pinch or scroll to zoom. While the gesture lasts, the layers
// already drawn are moved and scaled as they are, so the map, wind, clouds
// and labels move together under the finger and nothing disappears. A
// moment after it ends, everything is drawn afresh, sharp, for the new view.
function setupGestures() {
  const pointers = new Map();
  const layers = [base, skyC, trailC, fxC, labelsEl];
  let settle = null, frame = null, pinch = null, from = null;
  const begin = () => { if (!from) from = { ...state.zoom }; };
  const follow = () => {
    const z = state.zoom, g = z.k / from.k;
    const t = `translate(${z.x - from.x * g}px, ${z.y - from.y * g}px) scale(${g})`;
    for (const el of layers) el.style.transform = t;
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = null; if (from) follow(); });
    clearTimeout(settle);
    settle = setTimeout(function done() {
      if (pointers.size) { settle = setTimeout(done, 120); return; } // still touching
      from = null;
      for (const el of layers) el.style.transform = '';
      reproject();
      if (state.forecasts.size) render(); else render(true);
    }, 180);
  };
  const zoomAt = (px, py, f) => {
    begin();
    const z = state.zoom, k = Math.max(1, Math.min(6, z.k * f)), g = k / z.k;
    z.x = px - (px - z.x) * g; z.y = py - (py - z.y) * g; z.k = k;
    clampZoom(); schedule();
  };
  window.addEventListener('wheel', (e) => {
    if (e.target instanceof Element && e.target.closest('.panel, .facts')) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)));
  }, { passive: false });
  base.addEventListener('pointerdown', (e) => {
    base.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = null;
  });
  base.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const cur = [e.clientX, e.clientY];
    pointers.set(e.pointerId, cur);
    if (pointers.size === 1) {
      begin();
      state.zoom.x += cur[0] - prev[0]; state.zoom.y += cur[1] - prev[1];
      clampZoom(); schedule();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (pinch) {
        begin();
        state.zoom.x += mx - pinch.mx; state.zoom.y += my - pinch.my;
        zoomAt(mx, my, d / pinch.d);
      }
      pinch = { d, mx, my };
    }
  });
  const end = (e) => {
    pointers.delete(e.pointerId); pinch = null;
    if (from) schedule();
  };
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  base.addEventListener('dblclick', (e) => zoomAt(e.clientX, e.clientY, 2));
  $('reset').addEventListener('click', () => {
    state.zoom = { k: 1, x: 0, y: 0 }; clampZoom(); reproject(); render();
  });
}

async function refresh() {
  const status = $('status');
  const [loaded, aurora] = await Promise.all([
    loadForecasts(POINTS, {
      onProgress: (d, n) => { if (!state.forecasts.size) status.textContent = t('loading', d, n); },
    }),
    loadAurora(),
  ]);
  if (loaded.size) state.aurora = aurora;
  if (!loaded.size) {
    if (state.forecasts.size) return; // keep what is on screen
    try {
      const json = await (await fetch('data/snapshot.json')).json();
      const snap = fromSnapshot(json);
      state.forecasts = snap.forecasts;
      state.snapshotAt = snap.at;
      state.aurora = json.aurora ? makeAurora(json.aurora) : null;
    } catch (e) {
      status.textContent = t('loadFailed');
      setTimeout(refresh, 60000);
      return;
    }
  } else {
    state.forecasts = loaded;
    state.snapshotAt = null;
  }
  status.textContent = '';
  const loadedSet = state.forecasts;
  state.start = Math.floor(clockNow() / HOUR) * HOUR;
  state.maxHours = Math.max(1, Math.min(48, Math.floor((forecastEnd(loadedSet) - state.start) / HOUR)));
  slider.max = String(state.maxHours);
  if (state.offset > state.maxHours) state.offset = state.maxHours;
  document.body.classList.add('is-ready');
  render();
}

async function main() {
  initLang();
  applyLang();
  state.coast = await (await fetch('data/coast.json')).json();
  layout();
  render(true);
  // Relief and lights are extras: the map works without them, and they
  // arrive while the forecasts load.
  // The load event, not decode(): some mobile browsers reject decode() on
  // a large image that has loaded fine, and the relief was then skipped.
  const relief = new Image();
  const reliefLoaded = new Promise((resolve) => {
    relief.onload = () => { if (relief.naturalWidth) state.relief = relief; resolve(); };
    relief.onerror = () => resolve();
  });
  relief.src = 'data/relief.jpg';
  const extras = Promise.all([
    reliefLoaded,
    fetch('data/lights.json').then((r) => r.json()).then((l) => { state.lights = l; }, () => {}),
  ]);
  extras.then(() => { if (state.forecasts.size) render(); else render(true); });
  setupGestures();
  await refresh();
  const touch = matchMedia('(pointer: coarse)').matches;
  $('status').textContent = t(touch ? 'hintTouch' : 'hintMouse');
  setTimeout(() => { if ($('status').textContent === t(touch ? 'hintTouch' : 'hintMouse')) $('status').textContent = ''; }, 7000);

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { layout(); if (state.forecasts.size) render(); else render(true); }, 120);
  });
  slider.addEventListener('input', () => { togglePlay(false); setOffset(+slider.value); });
  playBtn.addEventListener('click', () => togglePlay());
  $('lang').addEventListener('click', () => { setLang(getLang() === 'en' ? 'no' : 'en'); applyLang(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selected) closePanel();
  });
  reduceMotion.addEventListener('change', () => render());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flow.stop(); else if (!reduceMotion.matches) flow.start();
  });

  // Live mode: let the light move with the clock, and pick up new forecasts.
  setInterval(() => { if (state.offset === 0 && !document.hidden) render(); }, 60000);
  setInterval(() => { if (!document.hidden) refresh(); }, 30 * 60000);
}

main();
