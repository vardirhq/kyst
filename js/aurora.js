// Northern lights from NOAA SWPC's OVATION aurora model: a 1° grid of the
// chance of seeing aurora overhead, for the next 30 to 90 minutes.
// https://www.swpc.noaa.gov/products/aurora-30-minute-forecast (public domain)

import { nearnessAt } from './map.js';

const API = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';
const LON0 = -20, LON1 = 60, LAT0 = 45, LAT1 = 85;
const HOUR = 3600000;

// The region around Norway, as { obs, at, lon0, lat0, w, h, v } with v in %.
// The saved snapshot stores this same shape.
function compact(json) {
  const w = LON1 - LON0 + 1, h = LAT1 - LAT0 + 1;
  const v = new Array(w * h).fill(0);
  for (const [lon360, lat, value] of json.coordinates) {
    const lon = lon360 >= 180 ? lon360 - 360 : lon360;
    if (lon < LON0 || lon > LON1 || lat < LAT0 || lat > LAT1) continue;
    v[(lat - LAT0) * w + (lon - LON0)] = value;
  }
  return {
    obs: Date.parse(json['Observation Time']), at: Date.parse(json['Forecast Time']),
    lon0: LON0, lat0: LAT0, w, h, v,
  };
}

export function makeAurora(c) {
  return {
    ...c,
    // Chance of aurora overhead at (lon, lat), in %.
    value(lon, lat) {
      const fx = Math.max(0, Math.min(c.w - 1.001, lon - c.lon0));
      const fy = Math.max(0, Math.min(c.h - 1.001, lat - c.lat0));
      const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * c.w + i;
      return (c.v[k] * (1 - tx) + c.v[k + 1] * tx) * (1 - ty) + (c.v[k + c.w] * (1 - tx) + c.v[k + c.w + 1] * tx) * ty;
    },
    // How much the forecast still says about `time`: 1 around now, 0 hours away.
    weight(time) {
      const before = c.obs - 1.5 * HOUR, after = c.at + 1.5 * HOUR;
      const off = time < before ? before - time : time > after ? time - after : 0;
      return Math.max(0, 1 - off / (1.5 * HOUR));
    },
  };
}

export async function loadAurora() {
  try {
    const res = await fetch(API);
    return res.ok ? makeAurora(compact(await res.json())) : null;
  } catch (e) {
    return null;
  }
}

export { compact as compactAurora };

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// What the aurora looks like from the ground on this view: strength per
// screen cell, from the model, the dark and the cloud cover.
export function auroraField(proj, aurora, light, conditions, time) {
  const weight = aurora ? aurora.weight(time) : 0;
  if (!weight) return null;
  const cell = 10;
  const gw = Math.ceil(proj.width / cell) + 1, gh = Math.ceil(proj.height / cell) + 1;
  const I = new Float32Array(gw * gh), lon = new Float32Array(gw * gh), lat = new Float32Array(gw * gh);
  const clouds = conditions.filter((c) => c.now).map((c) => [c.lon, c.lat, Math.cos(c.lat * Math.PI / 180), c.now.cloud / 100]);
  const active = [];
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const [lo, la] = proj.unproject(i * cell, j * cell);
      lon[k] = lo; lat[k] = la;
      const chance = aurora.value(lo, la);
      if (chance < 3) continue;
      // Aurora shows once the sky is dark: the sun 4° below the horizon or more.
      const dark = 1 - smooth(-10, -4, light.elAt(i * cell, j * cell));
      if (dark <= 0) continue;
      let sc = 0, sw = 0;
      for (const [plon, plat, cos, cl] of clouds) {
        const dx = (lo - plon) * cos, dy = la - plat;
        const wt = 1 / (dx * dx + dy * dy + 0.04);
        sc += cl * wt; sw += wt;
      }
      const cloud = sw ? sc / sw : 0;
      // Dimmer in the fog beyond Norway, so the coast keeps the eye.
      const focus = 0.4 + 0.6 * nearnessAt(i * cell, j * cell);
      I[k] = Math.min(1, (chance - 3) / 22) * dark * (1 - 0.6 * cloud) * weight * focus;
      if (I[k] > 0.01) active.push(k);
    }
  }
  if (!active.length) return null;
  return { cell, gw, gh, I, lon, lat, active: Int32Array.from(active) };
}

// The strongest aurora chance over the towns at `time`, or null.
export function bestAurora(aurora, towns, time) {
  if (!aurora || aurora.weight(time) < 0.5) return null;
  let best = null;
  for (const t of towns) {
    const v = aurora.value(t.lon, t.lat);
    if (!best || v > best.value) best = { town: t, value: v };
  }
  return best && best.value >= 5 ? best : null;
}
