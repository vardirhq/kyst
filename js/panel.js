// The side panel for one town: conditions at the shown time, sun times, and a
// 48-hour strip (night shading, temperature, rain, wind). Clicking the strip
// moves the time slider.

import { sample } from './weather.js';
import { sunElevation, sunTimes } from './sun.js';
import { t, getLang, describeSymbol, clock, shortDay } from './i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 360, H = 190;
const TOP = 34, TEMP_H = 86, RAIN_Y = 168, RAIN_H = 32;

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

const deg = (x) => `${Math.round(x) === 0 ? 0 : Math.round(x)}°`.replace('-', '−');

function chart(town, series, start, hours, shown, onPick) {
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'strip', role: 'img' });
  const x = (h) => 8 + (h / hours) * (W - 16);
  const pts = [];
  for (let h = 0; h <= hours; h++) pts.push(sample(series, start + h * 3600000));

  // Night shading, per hour at this town.
  for (let h = 0; h < hours; h++) {
    const el0 = sunElevation(start + (h + 0.5) * 3600000, town.lat, town.lon);
    if (el0 < -0.833) el('rect', { x: x(h), y: 0, width: x(h + 1) - x(h) + 0.5, height: H, class: el0 < -6 ? 'night' : 'dusk' }, svg);
  }

  // Temperature line, warm above zero and cold below.
  const temps = pts.map((p) => p.temp);
  let lo = Math.min(...temps), hi = Math.max(...temps);
  if (hi - lo < 6) { const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
  const y = (v) => TOP + (1 - (v - lo) / (hi - lo)) * TEMP_H;
  const zero = Math.max(0, Math.min(1, (y(0) - TOP) / TEMP_H));
  const defs = el('defs', {}, svg);
  const grad = el('linearGradient', { id: 'tempGrad-' + town.id, x1: 0, y1: TOP, x2: 0, y2: TOP + TEMP_H, gradientUnits: 'userSpaceOnUse' }, defs);
  el('stop', { offset: zero, 'stop-color': '#F08A6C' }, grad);
  el('stop', { offset: zero, 'stop-color': '#7DB4FF' }, grad);
  el('path', {
    d: pts.map((p, h) => `${h ? 'L' : 'M'}${x(h).toFixed(1)},${y(p.temp).toFixed(1)}`).join(''),
    fill: 'none', stroke: `url(#tempGrad-${town.id})`, 'stroke-width': 2.2, 'stroke-linejoin': 'round',
  }, svg);
  const iHi = temps.indexOf(Math.max(...temps)), iLo = temps.indexOf(Math.min(...temps));
  for (const i of new Set([iHi, iLo])) {
    el('text', { x: Math.min(W - 18, Math.max(18, x(i))), y: y(temps[i]) + (i === iHi ? -7 : 15), class: 'temp-label', 'text-anchor': 'middle' }, svg).textContent = deg(temps[i]);
  }

  // Rain, as bars along the bottom.
  const maxP = Math.max(2, ...pts.map((p) => p.precip));
  for (let h = 0; h < hours; h++) {
    const p = pts[h].precip;
    if (p < 0.05) continue;
    const bh = Math.max(2, (p / maxP) * RAIN_H);
    el('rect', { x: x(h) + 0.6, y: RAIN_Y - bh, width: x(h + 1) - x(h) - 1.2, height: bh, rx: 1, class: pts[h].temp < 0.5 ? 'snowbar' : 'rainbar' }, svg);
  }

  // Wind arrows every three hours, with speeds every six.
  for (let h = 0; h <= hours; h += 3) {
    const p = pts[h];
    const g = el('g', { transform: `translate(${x(h)},12) rotate(${p.dir + 180})` }, svg);
    el('path', { d: 'M0,-5 L3.2,3 L0,1.4 L-3.2,3 Z', class: 'arrow', opacity: Math.min(1, 0.35 + p.wind / 12) }, g);
    if (h % 6 === 0 && h > 0 && h < hours) {
      el('text', { x: x(h) + 6, y: 15, class: 'wind-label' }, svg).textContent = Math.round(p.wind);
    }
  }

  // Hour labels; weekday at midnight.
  for (let h = 1; h < hours; h++) {
    const time = start + h * 3600000;
    const hh = clock(time).slice(0, 2);
    if (+hh % 6 !== 0) continue;
    el('line', { x1: x(h), x2: x(h), y1: RAIN_Y, y2: RAIN_Y + 4, class: 'tick' }, svg);
    el('text', { x: x(h), y: H - 2, class: hh === '00' ? 'hour day' : 'hour', 'text-anchor': 'middle' }, svg)
      .textContent = hh === '00' ? shortDay(time) : hh;
  }
  el('line', { x1: 0, x2: W, y1: RAIN_Y, y2: RAIN_Y, class: 'baseline' }, svg);

  // The shown time.
  const sh = (shown - start) / 3600000;
  el('line', { x1: x(sh), x2: x(sh), y1: 0, y2: RAIN_Y, class: 'cursor' }, svg);

  svg.addEventListener('click', (e) => {
    const r = svg.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * W;
    onPick(Math.max(0, Math.min(hours, Math.round(((fx - 8) / (W - 16)) * hours))));
  });
  return svg;
}

export function renderPanel(root, { town, series, start, hours, shown, onPick, onClose }) {
  const now = sample(series, shown);
  root.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'panel-head';
  head.innerHTML = `<h2></h2><button class="panel-close" type="button" aria-label="${t('close')}">×</button>`;
  head.querySelector('h2').textContent = town.name;
  head.querySelector('button').addEventListener('click', onClose);
  root.appendChild(head);

  const big = document.createElement('div');
  big.className = 'panel-now';
  big.innerHTML = `<div class="panel-temp"></div><div class="panel-cond"><div class="cond"></div><div class="wind"><span class="arrow-i" aria-hidden="true">↑</span> <span class="wtext"></span></div></div>`;
  big.querySelector('.panel-temp').textContent = deg(now.temp);
  big.querySelector('.cond').textContent = describeSymbol(now.symbol);
  big.querySelector('.arrow-i').style.transform = `rotate(${now.dir + 180}deg)`;
  const mm = now.precip.toFixed(1).replace('.', getLang() === 'en' ? '.' : ',');
  big.querySelector('.wtext').textContent = `${t('wind')} ${Math.round(now.wind)} ${t('ms')}` + (now.precip >= 0.05 ? ` · ${mm} ${t('mm')}` : '');
  root.appendChild(big);

  const sun = sunTimes(shown, town.lat, town.lon);
  const sunEl = document.createElement('p');
  sunEl.className = 'panel-sun';
  sunEl.textContent = sun.polarNight ? t('polarNight')
    : sun.midnightSun ? t('midnightSun')
    : `${t('sunrise')} ${sun.rise ? clock(sun.rise) : '—'} · ${t('sunset')} ${sun.set ? clock(sun.set) : '—'}`;
  root.appendChild(sunEl);

  const label = document.createElement('div');
  label.className = 'panel-label';
  label.textContent = t('next48');
  root.appendChild(label);
  root.appendChild(chart(town, series, start, hours, shown, onPick));
}
