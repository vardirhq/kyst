// Projection and the static layer: sea, land, sunlight, clouds, graticule.
// The static layer is redrawn when the window size or the shown time changes.

import { sunElevation, daylight, blueHour, sunGlow } from './sun.js';
import { drawClouds } from './clouds.js';

const K = Math.cos(64 * Math.PI / 180); // keeps shapes right around mid-Norway
const BOUNDS = { west: 4.2, east: 31.6, south: 57.7, north: 71.4 };

export const COLORS = {
  seaDay: [103, 140, 160], seaNight: [9, 14, 24],
  landDay: [239, 238, 233], landNight: [38, 46, 61],
  nbDay: [222, 220, 212], nbNight: [27, 33, 45],
  twilight: [229, 150, 104],
  blueHour: [70, 96, 156],
  cloudDay: [190, 197, 206], cloudNight: [112, 126, 150],
};
// Extent of data/relief.jpg, a hillshade baked on this same projection
// (grey 128 is flat ground).
export const RELIEF = { west: -2, east: 42, south: 53, north: 72.6 };

const css = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;
export const mixColor = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));

// Fits Norway into the padded viewport, then applies the user's zoom and pan
// (`view` = { k, x, y }: screen = view.x + k * fitted).
export function makeProjection(width, height, pad, view = { k: 1, x: 0, y: 0 }) {
  const bw = (BOUNDS.east - BOUNDS.west) * K;
  const bh = BOUNDS.north - BOUNDS.south;
  const fit = Math.min((width - pad.left - pad.right) / bw, (height - pad.top - pad.bottom) / bh);
  const scale = fit * view.k;
  const ox = view.x + view.k * (pad.left + (width - pad.left - pad.right - bw * fit) / 2);
  const oy = view.y + view.k * (pad.top + (height - pad.top - pad.bottom - bh * fit) / 2);
  return {
    width, height, scale,
    kmToPx: scale / 111.2,
    project: (lon, lat) => [ox + (lon - BOUNDS.west) * K * scale, oy + (BOUNDS.north - lat) * scale],
    unproject: (x, y) => [BOUNDS.west + (x - ox) / (K * scale), BOUNDS.north - (y - oy) / scale],
  };
}

function pathFor(polys, proj) {
  const p = new Path2D();
  for (const poly of polys) {
    for (const ring of poly) {
      ring.forEach(([lon, lat], i) => {
        const [x, y] = proj.project(lon, lat);
        if (i) p.lineTo(x, y); else p.moveTo(x, y);
      });
      p.closePath();
    }
  }
  return p;
}

export function buildShapes(coast, proj) {
  const norway = pathFor(coast.norway, proj), neighbours = pathFor(coast.neighbours, proj);
  const land = new Path2D();
  land.addPath(norway); land.addPath(neighbours);
  return { norway, neighbours, land };
}

// One byte per CSS pixel: 1 on land, 0 at sea. Particles use it to stay offshore.
export function landMask(shapes, proj) {
  const w = Math.ceil(proj.width), h = Math.ceil(proj.height);
  const c = makeCanvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#000';
  x.fill(shapes.norway); x.fill(shapes.neighbours);
  const data = x.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 100 ? 1 : 0;
  return { w, h, at: (px, py) => {
    const ix = px | 0, iy = py | 0;
    return ix < 0 || iy < 0 || ix >= w || iy >= h ? 0 : mask[iy * w + ix];
  } };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Daylight sampled on a coarse grid; drawImage smooths it into a gradient.
function lightGrid(proj, time, cell) {
  const gw = Math.ceil(proj.width / cell) + 1, gh = Math.ceil(proj.height / cell) + 1;
  const day = new Float32Array(gw * gh), blue = new Float32Array(gw * gh);
  const glow = new Float32Array(gw * gh), elev = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const [lon, lat] = proj.unproject(i * cell, j * cell);
      const el = sunElevation(time, Math.max(-89, Math.min(89, lat)), lon);
      const k = j * gw + i;
      day[k] = daylight(el); blue[k] = blueHour(el); glow[k] = sunGlow(el); elev[k] = el;
    }
  }
  const toCanvas = (values, color, maxAlpha) => {
    const c = makeCanvas(gw, gh);
    const x = c.getContext('2d');
    const img = x.createImageData(gw, gh);
    for (let k = 0; k < values.length; k++) {
      img.data[k * 4] = color[0]; img.data[k * 4 + 1] = color[1]; img.data[k * 4 + 2] = color[2];
      img.data[k * 4 + 3] = Math.round(values[k] * maxAlpha * 255);
    }
    x.putImageData(img, 0, 0);
    return c;
  };
  const idx = (px, py) => Math.max(0, Math.min(gh - 1, Math.round(py / cell))) * gw
    + Math.max(0, Math.min(gw - 1, Math.round(px / cell)));
  return {
    dayAlpha: toCanvas(day, [255, 255, 255], 1),
    blue: toCanvas(blue, COLORS.blueHour, 0.5),
    dusk: toCanvas(glow, COLORS.twilight, 0.5),
    // Sunlight at a screen point, 0 to 1, blended between grid points.
    at(px, py) {
      const fx = Math.max(0, Math.min(gw - 1.001, px / cell)), fy = Math.max(0, Math.min(gh - 1.001, py / cell));
      const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * gw + i;
      return (day[k] * (1 - tx) + day[k + 1] * tx) * (1 - ty) + (day[k + gw] * (1 - tx) + day[k + gw + 1] * tx) * ty;
    },
    // Sun elevation in degrees at a screen point.
    elAt(px, py) { return elev[idx(px, py)]; },
    cellW: gw * cell, cellH: gh * cell,
  };
}

function paintScene(ctx, shapes, proj, sea, land, nb, relief, strength) {
  ctx.fillStyle = css(sea);
  ctx.fillRect(0, 0, proj.width, proj.height);
  ctx.fillStyle = css(nb);
  ctx.fill(shapes.neighbours);
  ctx.fillStyle = css(land);
  ctx.fill(shapes.norway);
  if (relief) {
    // Mountains and valleys: light from the north-west, on land only.
    const [x0, y0] = proj.project(RELIEF.west, RELIEF.north);
    const [x1, y1] = proj.project(RELIEF.east, RELIEF.south);
    ctx.save();
    ctx.clip(shapes.land);
    ctx.globalCompositeOperation = 'hard-light';
    ctx.globalAlpha = strength;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(relief, x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
  }
}

let cached = null;
function sceneCache(canvas, dpr, shapes, proj, relief) {
  if (cached && cached.shapes === shapes && cached.relief === relief &&
      cached.w === canvas.width && cached.h === canvas.height) return cached;
  const paint = (sea, land, nb, strength) => {
    const c = makeCanvas(canvas.width, canvas.height);
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintScene(x, shapes, proj, sea, land, nb, relief, strength);
    return c;
  };
  cached = { shapes, relief, w: canvas.width, h: canvas.height,
    night: paint(COLORS.seaNight, COLORS.landNight, COLORS.nbNight, 0.75),
    day: paint(COLORS.seaDay, COLORS.landDay, COLORS.nbDay, 0.9) };
  return cached;
}

// A reusable canvas for the masked daylight, so each frame doesn't allocate one.
let spare = null;
function scratch(w, h) {
  if (!spare || spare.width !== w || spare.height !== h) spare = makeCanvas(w, h);
  return spare;
}

// Fog of war: the forecasts cover Norway, so everything farther away fades
// into haze. Nearness comes from Norway's shape, blurred over ~120 km; the
// mask only changes with the view, so it is kept until the view moves.
const FOG_CELL = 8;
const FOG_KM = 120;
let fogMask = null;
function nearNorway(shapes, proj) {
  if (fogMask && fogMask.shapes === shapes) return fogMask;
  const r = Math.max(2, Math.round((FOG_KM * proj.kmToPx) / FOG_CELL)); // blur radius, cells
  const pad = r * 2;
  const gw = Math.ceil(proj.width / FOG_CELL) + 1 + pad * 2, gh = Math.ceil(proj.height / FOG_CELL) + 1 + pad * 2;
  const c = makeCanvas(gw, gh);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.setTransform(1 / FOG_CELL, 0, 0, 1 / FOG_CELL, pad, pad);
  x.fillStyle = '#000';
  x.fill(shapes.norway);
  const data = x.getImageData(0, 0, gw, gh).data;
  const inside = new Float32Array(gw * gh);
  for (let k = 0; k < inside.length; k++) inside[k] = data[k * 4 + 3] / 255;
  // Three box blurs, across and down, come close to a Gaussian.
  let a = Float32Array.from(inside), b = new Float32Array(gw * gh);
  const pass = (src, dst, w, h, step, stride) => {
    for (let line = 0; line < (step === 1 ? h : w); line++) {
      const base = step === 1 ? line * w : line;
      const n = step === 1 ? w : h;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[base + Math.max(0, Math.min(n - 1, i)) * stride];
      for (let i = 0; i < n; i++) {
        dst[base + i * stride] = sum / (2 * r + 1);
        sum += src[base + Math.min(n - 1, i + r + 1) * stride] - src[base + Math.max(0, i - r) * stride];
      }
    }
  };
  for (let k = 0; k < 3; k++) {
    pass(a, b, gw, gh, 1, 1); [a, b] = [b, a];
    pass(a, b, gw, gh, 0, gw); [a, b] = [b, a];
  }
  const near = new Float32Array(gw * gh);
  for (let k = 0; k < near.length; k++) {
    const t = Math.max(0, Math.min(1, a[k] / 0.3));
    near[k] = Math.max(inside[k], t * t * (3 - 2 * t));
  }
  const canvas = makeCanvas(gw, gh);
  fogMask = { shapes, near, gw, gh, pad, canvas, img: canvas.getContext('2d').createImageData(gw, gh) };
  return fogMask;
}

// How near Norway a screen point is, 1 inside to 0 deep in the fog.
export function nearnessAt(x, y) {
  const f = fogMask;
  if (!f) return 1;
  const i = Math.max(0, Math.min(f.gw - 1, Math.round(x / FOG_CELL) + f.pad));
  const j = Math.max(0, Math.min(f.gh - 1, Math.round(y / FOG_CELL) + f.pad));
  return f.near[j * f.gw + i];
}

function drawFog(ctx, shapes, proj, light) {
  const f = nearNorway(shapes, proj);
  const d = f.img.data;
  for (let j = 0; j < f.gh; j++) {
    for (let i = 0; i < f.gw; i++) {
      const k = j * f.gw + i, o = k * 4;
      const fog = 1 - f.near[k];
      if (fog <= 0.001) { d[o + 3] = 0; continue; }
      const day = light.at((i - f.pad) * FOG_CELL, (j - f.pad) * FOG_CELL);
      const col = mixColor([10, 14, 24], [208, 211, 210], day);
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2];
      d[o + 3] = fog * (165 - 35 * day);
    }
  }
  f.canvas.getContext('2d').putImageData(f.img, 0, 0);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(f.canvas, -f.pad * FOG_CELL, -f.pad * FOG_CELL, f.gw * FOG_CELL, f.gh * FOG_CELL);
  ctx.restore();
}

// One soft warm dot, drawn many times for the lights of towns and villages.
let glow = null;
function glowSprite() {
  if (glow) return glow;
  glow = makeCanvas(64, 64);
  const x = glow.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,236,200,1)');
  g.addColorStop(0.12, 'rgba(255,200,130,0.85)');
  g.addColorStop(0.4, 'rgba(255,160,80,0.22)');
  g.addColorStop(1, 'rgba(255,140,60,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return glow;
}

// Places with people, lit where it is dark. `lights` is [[lon, lat, pop]].
function drawLights(ctx, proj, light, lights, zoomK, cloudAt) {
  const sprite = glowSprite();
  // Sized with the map: smaller on a phone's whole-coast view, larger zoomed in.
  const grow = Math.max(0.45, Math.sqrt(proj.scale / 60));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [lon, lat, pop] of lights) {
    const [x, y] = proj.project(lon, lat);
    if (x < -40 || y < -40 || x > proj.width + 40 || y > proj.height + 40) continue;
    const dark = 1 - light.at(x, y);
    if (dark < 0.05) continue;
    const cloud = cloudAt ? cloudAt(x, y) : 0;
    const r = (2.2 + Math.sqrt(pop) / 55) * grow * (1 + cloud * 0.8);
    ctx.globalAlpha = Math.min(1, 0.22 + Math.log10(pop) / 9) * dark * (1 - cloud * 0.5);
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  }
  ctx.restore();
}

export function drawBase(canvas, dpr, shapes, proj, time, conditions, labels, extras = {}) {
  const { relief = null, lights = null, zoomK = 1 } = extras;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const light = lightGrid(proj, time, 14);

  // Night first, then the daylit version masked by the light grid. Both
  // scenes only change with the view, so they are kept until it moves.
  const scenes = sceneCache(canvas, dpr, shapes, proj, relief);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(scenes.night, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Twilight's blue light over the night, before any sunlight.
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(light.blue, 0, 0, light.cellW, light.cellH);
  ctx.restore();
  const day = scratch(canvas.width, canvas.height);
  const dctx = day.getContext('2d');
  dctx.setTransform(1, 0, 0, 1, 0, 0);
  dctx.globalCompositeOperation = 'copy';
  dctx.drawImage(scenes.day, 0, 0);
  dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  dctx.globalCompositeOperation = 'destination-in';
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(light.dayAlpha, 0, 0, light.cellW, light.cellH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(day, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Warm light only where the sun is right at the horizon.
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(light.dusk, 0, 0, light.cellW, light.cellH);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.3;
  ctx.drawImage(light.dusk, 0, 0, light.cellW, light.cellH);
  ctx.restore();


  // Clouds, then the lights, dimmed and spread where clouds cover them.
  const cloudAt = drawClouds(ctx, proj, conditions, light, time, zoomK);
  if (lights) drawLights(ctx, proj, light, lights, zoomK, cloudAt);

  // Beyond the forecasts' reach, fog.
  drawFog(ctx, shapes, proj, light);

  // Coastline, faint so the light does the work.
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.stroke(shapes.norway);

  // Latitudes, and the Arctic Circle with its name.
  ctx.font = "11px 'Space Mono', ui-monospace, monospace";
  for (const lat of [60, 65, 70]) {
    const [x0, y] = proj.project(BOUNDS.west, lat);
    const [x1] = proj.project(BOUNDS.east, lat);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillText(lat + '°N', x0 + 4, y - 5);
  }
  const ac = 66.5634;
  const [ax0, ay] = proj.project(BOUNDS.west, ac);
  const [ax1] = proj.project(BOUNDS.east, ac);
  ctx.strokeStyle = 'rgba(157,155,240,0.45)';
  ctx.setLineDash([4, 5]);
  ctx.beginPath(); ctx.moveTo(ax0, ay); ctx.lineTo(ax1, ay); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(176,174,245,0.75)';
  ctx.fillText(labels.arctic, ax0 + 4, ay - 5);

  return light;
}
