// Clouds from the forecasts' cloud cover. A noise texture fixed to the ground
// is cut at the level that leaves the forecast share of sky covered, so 30 %
// cover gives scattered clouds and 100 % a closed deck. The texture drifts
// with the mean wind as time passes.

const mixColor = (a, b, f) => a.map((x, i) => Math.round(x + (b[i] - x) * f));
const K = Math.cos(64 * Math.PI / 180);
const SIZE = 1.05;  // degrees of latitude per noise unit: clouds of ~50-150 km
const HOUR = 3600000;

function hash(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y) {
  let sum = 0, amp = 0.5, f = 1;
  for (let o = 0; o < 5; o++) { sum += amp * noise(x * f + o * 17.3, y * f - o * 9.1); amp *= 0.5; f *= 2.03; }
  return sum / 0.96875;
}

// The noise's own distribution, so a cover fraction maps to the right cut.
let quantiles = null;
function cutFor(cover) {
  if (!quantiles) {
    const s = [];
    for (let i = 0; i < 4096; i++) s.push(fbm(hash(i, 7) * 900, hash(i, 11) * 900));
    quantiles = s.sort((a, b) => a - b);
  }
  const q = Math.max(0, Math.min(1, 1 - cover));
  return quantiles[Math.min(quantiles.length - 1, Math.floor(q * quantiles.length))];
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

let work = null; // reused canvases and pixel buffers

export function drawClouds(ctx, proj, conditions, light, time, zoomK) {
  const pts = conditions.filter((c) => c.now).map((c) => ({
    lon: c.lon, lat: c.lat, cos: Math.cos(c.lat * Math.PI / 180), cover: c.now.cloud / 100, u: c.now.u, v: c.now.v,
  }));
  if (!pts.length) return () => 0;

  // Cover on a coarse grid, by inverse distance; bilinear in between.
  const CC = 24;
  const cw = Math.ceil(proj.width / CC) + 2, ch = Math.ceil(proj.height / CC) + 2;
  const cover = new Float32Array(cw * ch);
  const REACH = 2.6; // degrees (~290 km): no clouds made up farther from the forecasts
  for (let j = 0; j < ch; j++) {
    for (let i = 0; i < cw; i++) {
      const [lon, lat] = proj.unproject(i * CC, j * CC);
      let s = 0, w = 0, near = Infinity;
      for (const p of pts) {
        const dx = (lon - p.lon) * p.cos, dy = lat - p.lat, d2 = dx * dx + dy * dy;
        const wt = 1 / (d2 + 0.05);
        s += p.cover * wt; w += wt;
        if (d2 < near) near = d2;
      }
      cover[j * cw + i] = (s / w) * smooth(REACH, REACH * 0.55, Math.sqrt(near));
    }
  }

  // Drift with the mean wind, in degrees, from an absolute clock so the
  // clouds move on as the time slider does.
  let mu = 0, mv = 0;
  for (const p of pts) { mu += p.u; mv += p.v; }
  mu /= pts.length; mv /= pts.length;
  const hours = time / HOUR;
  const driftX = ((hours * mu * 3.6) / 111.2) % 5000, driftY = ((hours * mv * 3.6) / 111.2) % 5000;

  const cell = 4;
  const gw = Math.ceil(proj.width / cell) + 1, gh = Math.ceil(proj.height / cell) + 1;
  if (!work || work.gw !== gw || work.gh !== gh) {
    const mk = () => { const c = document.createElement('canvas'); c.width = gw; c.height = gh; return c; };
    const cloud = mk(), shade = mk();
    work = { gw, gh, cloud, shade,
      ci: cloud.getContext('2d').createImageData(gw, gh), si: shade.getContext('2d').createImageData(gw, gh) };
  }
  const cd = work.ci.data, sd = work.si.data;
  const dens = new Float32Array(gw * gh);
  const [lon0, lat0] = proj.unproject(0, 0);
  const [lon1, lat1] = proj.unproject(cell, cell);
  const dLon = lon1 - lon0, dLat = lat1 - lat0;
  let any = false;
  for (let j = 0; j < gh; j++) {
    const lat = lat0 + j * dLat;
    const fy = (j * cell) / CC, j0 = Math.min(ch - 2, fy | 0), ty = fy - j0;
    for (let i = 0; i < gw; i++) {
      const o = (j * gw + i) * 4;
      const fx = (i * cell) / CC, i0 = Math.min(cw - 2, fx | 0), tx = fx - i0;
      const k = j0 * cw + i0;
      const c = (cover[k] * (1 - tx) + cover[k + 1] * tx) * (1 - ty) + (cover[k + cw] * (1 - tx) + cover[k + cw + 1] * tx) * ty;
      if (c < 0.04) { cd[o + 3] = 0; sd[o + 3] = 0; continue; }
      const lon = lon0 + i * dLon;
      const n = fbm((lon * K - driftX) / SIZE, (lat - driftY) / SIZE);
      const cut = cutFor(c);
      // Soft edges, thicker towards the middle of each cloud.
      const d = smooth(cut - 0.05, cut + 0.16, n) * (0.55 + 0.45 * smooth(cut, cut + 0.28, n)) * Math.min(1, c * 2.2);
      dens[j * gw + i] = d;
      if (d < 0.01) { cd[o + 3] = 0; sd[o + 3] = 0; continue; }
      any = true;
      const day = light.at(i * cell, j * cell);
      // Thin and dark at night, so the map and the lights still read;
      // bright white by day.
      const col = mixColor([104, 116, 142], [246, 247, 250], day);
      cd[o] = col[0]; cd[o + 1] = col[1]; cd[o + 2] = col[2];
      cd[o + 3] = d * (120 + 80 * day);
      sd[o] = 10; sd[o + 1] = 16; sd[o + 2] = 30;
      sd[o + 3] = d * 70 * day;
    }
  }
  // How cloudy it is at a screen point, 0 to 1, for the lights below.
  const at = (x, y) => dens[Math.max(0, Math.min(gh - 1, Math.round(y / cell))) * gw + Math.max(0, Math.min(gw - 1, Math.round(x / cell)))];
  if (!any) return at;
  work.cloud.getContext('2d').putImageData(work.ci, 0, 0);
  work.shade.getContext('2d').putImageData(work.si, 0, 0);
  const W = gw * cell, H = gh * cell, off = 7 * Math.sqrt(zoomK);
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(work.shade, off, off * 1.3, W, H);   // shadows, by day
  ctx.drawImage(work.cloud, 0, 0, W, H);
  ctx.restore();
  return at;
}
