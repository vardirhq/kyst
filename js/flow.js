// Moving layers: wind streaks over the sea, and rain or snow around the
// forecast points that have it. Wind between points is interpolated by
// inverse distance, on a coarse grid that is rebuilt when the time changes.

import { COLORS, mixColor } from './map.js';

const CELL = 16;        // wind grid spacing, CSS px
const SPEED = 3.2;      // CSS px per second for each m/s: legible, not literal
const KM_PER_DEG = 111.2;
const REACH_KM = 230;   // no wind drawn farther than this from a forecast point

// Wind colour by strength, in m/s: calm air is faint, gales burn orange.
// The legend in index.html uses the same colours.
export const WIND_SCALE = [
  { from: 0, rgb: '205,228,238', a: 0.26, w: 0.9 },
  { from: 4, rgb: '238,246,248', a: 0.5, w: 1.1 },
  { from: 8, rgb: '255,236,160', a: 0.75, w: 1.3 },
  { from: 13, rgb: '255,182,92', a: 0.88, w: 1.5 },
  { from: 20, rgb: '255,112,84', a: 0.95, w: 1.7 },
];

export function windGrid(proj, conditions) {
  const gw = Math.ceil(proj.width / CELL) + 2, gh = Math.ceil(proj.height / CELL) + 2;
  const u = new Float32Array(gw * gh), v = new Float32Array(gw * gh);
  const near = new Float32Array(gw * gh); // 1 close to a forecast point, 0 out of reach
  const pts = conditions.filter((c) => c.now).map((c) => ({
    lat: c.lat, cos: Math.cos(c.lat * Math.PI / 180), lon: c.lon, u: c.now.u, v: c.now.v,
  }));
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const [lon, lat] = proj.unproject(i * CELL, j * CELL);
      let su = 0, sv = 0, sw = 0, nearest = Infinity;
      for (const p of pts) {
        const dx = (lon - p.lon) * p.cos * KM_PER_DEG, dy = (lat - p.lat) * KM_PER_DEG;
        const d2 = dx * dx + dy * dy;
        nearest = Math.min(nearest, d2);
        const w = 1 / (d2 + 400); // softened so no point spikes
        su += p.u * w; sv += p.v * w; sw += w;
      }
      u[j * gw + i] = sw ? su / sw : 0;
      v[j * gw + i] = sw ? sv / sw : 0;
      const d = Math.sqrt(nearest), t = Math.max(0, Math.min(1, (REACH_KM - d) / (REACH_KM * 0.45)));
      near[j * gw + i] = t * t * (3 - 2 * t);
    }
  }
  return {
    // How close (x, y) is to the forecasts: 1 near a point, fading to 0 at
    // REACH_KM, so the wind thins out instead of stopping at a hard line.
    near(x, y) {
      const i = Math.round(x / CELL), j = Math.round(y / CELL);
      return i >= 0 && j >= 0 && i < gw && j < gh ? near[j * gw + i] : 0;
    },
    // Screen velocity in px/s at (x, y), bilinear between grid nodes.
    at(x, y) {
      const fx = Math.max(0, Math.min(gw - 1.001, x / CELL)), fy = Math.max(0, Math.min(gh - 1.001, y / CELL));
      const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j;
      const k = j * gw + i;
      const lerp = (a) => (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + gw] * (1 - tx) + a[k + gw + 1] * tx) * ty;
      return [lerp(u) * SPEED, -lerp(v) * SPEED];
    },
  };
}

export function createFlow(trailCanvas, fxCanvas, skyCanvas) {
  const trail = trailCanvas.getContext('2d');
  const fx = fxCanvas.getContext('2d');
  const sky = skyCanvas.getContext('2d');
  let state = null;
  let particles = [];
  let drops = [];
  let last = 0;
  let clockT = Math.random() * 100; // seconds, for the aurora's motion
  let aur = null;                   // aurora field and its small canvas

  function seaSpot(mask, w, h) {
    for (let n = 0; n < 40; n++) {
      const x = Math.random() * w, y = Math.random() * h;
      if (!mask.at(x, y) && state.wind.near(x, y) > Math.random()) return [x, y];
    }
    return [Math.random() * w, Math.random() * h];
  }

  function spawn(p) {
    const [x, y] = seaSpot(state.mask, state.w, state.h);
    p.x = x; p.y = y; p.age = 0; p.life = 4 + Math.random() * 6;
    p.cut = Math.random(); // dies where the reach falls below this
    return p;
  }

  function setScene(next) {
    const resized = !state || next.viewKey !== state.viewKey;
    state = next;
    if (resized) {
      const count = Math.min(1400, Math.round((next.w * next.h) / 1100));
      particles = Array.from({ length: count }, () => spawn({}));
      particles.forEach((p) => { p.age = Math.random() * p.life; });
      trail.setTransform(1, 0, 0, 1, 0, 0);
      trail.clearRect(0, 0, trailCanvas.width, trailCanvas.height);
    }
    // Rain and snow emitters, from the conditions at the shown time.
    const r = 48 * next.proj.kmToPx;
    drops = [];
    for (const c of next.conditions) {
      if (!c.now || c.now.precip < 0.05) continue;
      const [x, y] = next.proj.project(c.lon, c.lat);
      const snow = c.now.temp < 0.5;
      const n = Math.min(70, Math.round(10 + c.now.precip * 22));
      const col = snow
        ? mixColor([235, 240, 250], [60, 78, 104], next.light.at(x, y))
        : mixColor([150, 190, 255], [36, 74, 132], next.light.at(x, y));
      for (let k = 0; k < n; k++) {
        drops.push({ cx: x, cy: y, r, snow, col: `rgb(${col.join(',')})`, x: 0, y: 0, age: 0, life: 0, a: 0 });
      }
    }
    drops.forEach((d) => respawnDrop(d, true));

    aur = null;
    if (!next.aurora) {
      sky.setTransform(1, 0, 0, 1, 0, 0);
      sky.clearRect(0, 0, skyCanvas.width, skyCanvas.height);
    } else {
      const a = next.aurora;
      const small = document.createElement('canvas');
      small.width = a.gw; small.height = a.gh;
      aur = { a, small, img: small.getContext('2d').createImageData(a.gw, a.gh), next: 0 };
    }
  }

  // Aurora: a few wavy curtains running east and west, brightening and
  // fading along their length, with faint rays; green at the bottom, violet
  // higher up. The forecast decides where and how strong. Drawn on its own
  // layer about ten times a second: it moves slowly, and that keeps it cheap.
  function drawAurora(T) {
    const { a, img, small } = aur;
    const d = img.data;
    for (const k of a.active) {
      const lo = a.lon[k], la = a.lat[k];
      const wave = la * 2.6 + 1.4 * Math.sin(lo * 0.21 + T * 0.045) + 0.6 * Math.sin(lo * 0.57 - T * 0.07);
      // Position within a band, 0 at its sharp southern edge, 1 at its faded
      // northern side: like real curtains, bright at the bottom, fading up.
      let q = (wave + T * 0.03) / (Math.PI * 2);
      q -= Math.floor(q);
      const curtain = Math.min(1, q * 14) * Math.pow(1 - q, 2.6);
      const violet = Math.max(0, 1 - Math.abs(q - 0.42) / 0.22) * 0.55;
      const along = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(lo * 0.38 - T * 0.11 + wave * 0.5));
      const rays = 0.82 + 0.18 * Math.sin(lo * 11 + 3 * Math.sin(la * 1.3 + T * 0.3) + T * 0.9);
      const v = a.I[k] * (0.1 + 0.9 * curtain * along) * rays + a.I[k] * violet * along * 0.35;
      const f = Math.min(1, violet * 1.4);
      const o = k * 4;
      d[o] = 70 + 100 * f; d[o + 1] = 255 - 165 * f; d[o + 2] = 160 + 95 * f;
      d[o + 3] = Math.min(255, v * 290);
    }
    small.getContext('2d').putImageData(img, 0, 0);
    sky.setTransform(1, 0, 0, 1, 0, 0);
    sky.clearRect(0, 0, skyCanvas.width, skyCanvas.height);
    sky.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    sky.drawImage(small, 0, 0, a.gw * a.cell, a.gh * a.cell);
  }

  function respawnDrop(d, scatter) {
    const ang = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * d.r;
    d.x = d.cx + Math.cos(ang) * rad; d.y = d.cy + Math.sin(ang) * rad;
    d.life = d.snow ? 2.5 + Math.random() * 2.5 : 0.35 + Math.random() * 0.5;
    d.age = scatter ? Math.random() * d.life : 0;
  }

  function step(dt) {
    const { dpr, wind, mask } = state;
    trail.setTransform(dpr, 0, 0, dpr, 0, 0);
    trail.globalCompositeOperation = 'destination-out';
    trail.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 1.3)})`; // long tails read as flow, not rain
    trail.fillRect(0, 0, state.w, state.h);
    trail.globalCompositeOperation = 'source-over';
    trail.lineCap = 'round';

    // Bucket by strength so a frame needs only a few stroke calls.
    const buckets = WIND_SCALE.map(() => new Path2D());
    for (const p of particles) {
      p.age += dt;
      const [vx, vy] = wind.at(p.x, p.y);
      const nx = p.x + vx * dt, ny = p.y + vy * dt;
      if (p.age > p.life || mask.at(nx, ny) || wind.near(nx, ny) < p.cut || nx < 0 || ny < 0 || nx > state.w || ny > state.h) {
        spawn(p);
        continue;
      }
      const sp = Math.hypot(vx, vy) / SPEED;
      let b = 0;
      while (b < WIND_SCALE.length - 1 && sp >= WIND_SCALE[b + 1].from) b++;
      buckets[b].moveTo(p.x, p.y);
      buckets[b].lineTo(nx, ny);
      p.x = nx; p.y = ny;
    }
    buckets.forEach((path, b) => {
      const { rgb, a, w } = WIND_SCALE[b];
      trail.strokeStyle = `rgba(${rgb},${a})`;
      trail.lineWidth = w;
      trail.stroke(path);
    });

    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, state.w, state.h);
    clockT += dt;
    if (aur && clockT >= aur.next) { drawAurora(clockT); aur.next = clockT + 0.1; }
    for (const d of drops) {
      d.age += dt;
      if (d.age > d.life) respawnDrop(d, false);
      const [vx, vy] = wind.at(d.x, d.y);
      const fade = Math.sin(Math.PI * Math.min(1, d.age / d.life));
      fx.globalAlpha = fade * (d.snow ? 0.95 : 0.8);
      if (d.snow) {
        d.x += (vx * 0.35 + Math.sin(d.age * 3 + d.cx) * 4) * dt;
        d.y += (vy * 0.35 + 3) * dt;
        fx.fillStyle = d.col;
        fx.fillRect(d.x - 1, d.y - 1, 2, 2);
      } else {
        // Rain falls: mostly downward, leaning a little with the wind.
        const rx = vx * 0.2, ry = vy * 0.2 + 26;
        d.x += rx * dt; d.y += ry * dt;
        const len = 6;
        const m = Math.hypot(rx, ry) || 1;
        fx.strokeStyle = d.col;
        fx.lineWidth = 1.3;
        fx.beginPath();
        fx.moveTo(d.x, d.y);
        fx.lineTo(d.x - (rx / m) * len, d.y - (ry / m) * len);
        fx.stroke();
      }
    }
    fx.globalAlpha = 1;
  }

  let running = false;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (state) step(dt);
    requestAnimationFrame(frame);
  }

  return {
    setScene,
    clear() {
      running = false;
      trail.setTransform(1, 0, 0, 1, 0, 0); trail.clearRect(0, 0, trailCanvas.width, trailCanvas.height);
      fx.setTransform(1, 0, 0, 1, 0, 0); fx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
      sky.setTransform(1, 0, 0, 1, 0, 0); sky.clearRect(0, 0, skyCanvas.width, skyCanvas.height);
      state = null; aur = null;
    },
    start() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } },
    stop() { running = false; },
    // For reduced motion: draw a still picture of the flow instead.
    still() {
      if (!state) return;
      running = false;
      for (let n = 0; n < 90; n++) step(1 / 30);
    },
  };
}
