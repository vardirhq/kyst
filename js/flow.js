// Moving layers: wind streaks over the sea, and rain or snow around the
// forecast points that have it. Wind between points is interpolated by
// inverse distance, on a coarse grid that is rebuilt when the time changes.

import { COLORS, mixColor } from './map.js';

const CELL = 16;        // wind grid spacing, CSS px
const SPEED = 3.2;      // CSS px per second for each m/s: legible, not literal
const KM_PER_DEG = 111.2;

export function windGrid(proj, conditions) {
  const gw = Math.ceil(proj.width / CELL) + 2, gh = Math.ceil(proj.height / CELL) + 2;
  const u = new Float32Array(gw * gh), v = new Float32Array(gw * gh);
  const pts = conditions.filter((c) => c.now).map((c) => ({
    lat: c.lat, cos: Math.cos(c.lat * Math.PI / 180), lon: c.lon, u: c.now.u, v: c.now.v,
  }));
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const [lon, lat] = proj.unproject(i * CELL, j * CELL);
      let su = 0, sv = 0, sw = 0;
      for (const p of pts) {
        const dx = (lon - p.lon) * p.cos * KM_PER_DEG, dy = (lat - p.lat) * KM_PER_DEG;
        const w = 1 / (dx * dx + dy * dy + 400); // softened so no point spikes
        su += p.u * w; sv += p.v * w; sw += w;
      }
      u[j * gw + i] = sw ? su / sw : 0;
      v[j * gw + i] = sw ? sv / sw : 0;
    }
  }
  return {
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

export function createFlow(trailCanvas, fxCanvas) {
  const trail = trailCanvas.getContext('2d');
  const fx = fxCanvas.getContext('2d');
  let state = null;
  let particles = [];
  let drops = [];
  let last = 0;

  function seaSpot(mask, w, h) {
    for (let n = 0; n < 30; n++) {
      const x = Math.random() * w, y = Math.random() * h;
      if (!mask.at(x, y)) return [x, y];
    }
    return [Math.random() * w, Math.random() * h];
  }

  function spawn(p) {
    const [x, y] = seaSpot(state.mask, state.w, state.h);
    p.x = x; p.y = y; p.age = 0; p.life = 2 + Math.random() * 4;
    return p;
  }

  function setScene(next) {
    const resized = !state || next.viewKey !== state.viewKey;
    state = next;
    if (resized) {
      const count = Math.min(1800, Math.round((next.w * next.h) / 900));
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
    trail.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 3.2)})`;
    trail.fillRect(0, 0, state.w, state.h);
    trail.globalCompositeOperation = 'source-over';
    trail.lineCap = 'round';

    // Bucket by strength so a frame needs only a few stroke calls.
    const buckets = [new Path2D(), new Path2D(), new Path2D(), new Path2D()];
    for (const p of particles) {
      p.age += dt;
      const [vx, vy] = wind.at(p.x, p.y);
      const nx = p.x + vx * dt, ny = p.y + vy * dt;
      if (p.age > p.life || mask.at(nx, ny) || nx < 0 || ny < 0 || nx > state.w || ny > state.h) {
        spawn(p);
        continue;
      }
      const sp = Math.hypot(vx, vy) / SPEED;
      const b = sp < 4 ? 0 : sp < 8 ? 1 : sp < 13 ? 2 : 3;
      buckets[b].moveTo(p.x, p.y);
      buckets[b].lineTo(nx, ny);
      p.x = nx; p.y = ny;
    }
    const alphas = [0.16, 0.32, 0.52, 0.78];
    const widths = [0.9, 1.1, 1.3, 1.6];
    buckets.forEach((path, b) => {
      trail.strokeStyle = `rgba(255,255,255,${alphas[b]})`;
      trail.lineWidth = widths[b];
      trail.stroke(path);
    });

    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, state.w, state.h);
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
        d.x += vx * 0.6 * dt; d.y += (vy * 0.6 + 14) * dt;
        const len = 5;
        const m = Math.hypot(vx * 0.6, vy * 0.6 + 14) || 1;
        fx.strokeStyle = d.col;
        fx.lineWidth = 1;
        fx.beginPath();
        fx.moveTo(d.x, d.y);
        fx.lineTo(d.x - (vx * 0.6 / m) * len, d.y - ((vy * 0.6 + 14) / m) * len);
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
      state = null;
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
