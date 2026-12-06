// Projection and the static layer: sea, land, sunlight, clouds, graticule.
// The static layer is redrawn when the window size or the shown time changes.

import { sunElevation, daylight, twilight } from './sun.js';

const K = Math.cos(64 * Math.PI / 180); // keeps shapes right around mid-Norway
const BOUNDS = { west: 4.2, east: 31.6, south: 57.7, north: 71.4 };

export const COLORS = {
  seaDay: [103, 140, 160], seaNight: [9, 14, 24],
  landDay: [239, 238, 233], landNight: [38, 46, 61],
  nbDay: [222, 220, 212], nbNight: [27, 33, 45],
  twilight: [229, 150, 104],
  cloudDay: [190, 197, 206], cloudNight: [112, 126, 150],
};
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
  return { norway: pathFor(coast.norway, proj), neighbours: pathFor(coast.neighbours, proj) };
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
  const day = new Float32Array(gw * gh), dusk = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const [lon, lat] = proj.unproject(i * cell, j * cell);
      const el = sunElevation(time, Math.max(-89, Math.min(89, lat)), lon);
      day[j * gw + i] = daylight(el);
      dusk[j * gw + i] = twilight(el);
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
  return {
    dayAlpha: toCanvas(day, [255, 255, 255], 1),
    dusk: toCanvas(dusk, COLORS.twilight, 0.55),
    at(px, py) {
      const i = Math.max(0, Math.min(gw - 1, Math.round(px / cell)));
      const j = Math.max(0, Math.min(gh - 1, Math.round(py / cell)));
      return day[j * gw + i];
    },
    cellW: gw * cell, cellH: gh * cell,
  };
}

function paintScene(ctx, shapes, proj, sea, land, nb) {
  ctx.fillStyle = css(sea);
  ctx.fillRect(0, 0, proj.width, proj.height);
  ctx.fillStyle = css(nb);
  ctx.fill(shapes.neighbours);
  ctx.fillStyle = css(land);
  ctx.fill(shapes.norway);
}

export function drawBase(canvas, dpr, shapes, proj, time, conditions, labels) {
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const light = lightGrid(proj, time, 14);

  // Night first, then the daylit version masked by the light grid.
  paintScene(ctx, shapes, proj, COLORS.seaNight, COLORS.landNight, COLORS.nbNight);
  const day = makeCanvas(canvas.width, canvas.height);
  const dctx = day.getContext('2d');
  dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintScene(dctx, shapes, proj, COLORS.seaDay, COLORS.landDay, COLORS.nbDay);
  dctx.globalCompositeOperation = 'destination-in';
  dctx.imageSmoothingQuality = 'high';
  dctx.drawImage(light.dayAlpha, 0, 0, light.cellW, light.cellH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(day, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Warm band where the sun is just below or above the horizon.
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(light.dusk, 0, 0, light.cellW, light.cellH);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.35;
  ctx.drawImage(light.dusk, 0, 0, light.cellW, light.cellH);
  ctx.restore();

  // Cloud cover as soft veils around each forecast point.
  const r = 115 * proj.kmToPx;
  for (const c of conditions) {
    if (!c.now || c.now.cloud < 8) continue;
    const [x, y] = proj.project(c.lon, c.lat);
    const col = mixColor(COLORS.cloudNight, COLORS.cloudDay, light.at(x, y));
    const a = (c.now.cloud / 100) * 0.2;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, css(col, a));
    g.addColorStop(0.6, css(col, a * 0.55));
    g.addColorStop(1, css(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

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
