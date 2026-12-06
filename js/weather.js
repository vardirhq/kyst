// Forecasts from MET Norway's Locationforecast 2.0 (compact).
// https://api.met.no/weatherapi/locationforecast/2.0/documentation
// Data © MET Norway, licensed under NLOD 2.0 and CC BY 4.0.
// Responses carry Expires headers, so the browser cache keeps repeat visits
// from asking again until there is a new forecast.

const API = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';

function parse(json) {
  return json.properties.timeseries.map((s) => {
    const i = s.data.instant.details;
    const n1 = s.data.next_1_hours, n6 = s.data.next_6_hours;
    const precip = n1 ? n1.details.precipitation_amount
      : n6 ? n6.details.precipitation_amount / 6 : 0;
    const symbol = (n1 || n6 || s.data.next_12_hours || { summary: {} }).summary.symbol_code || null;
    const rad = i.wind_from_direction * Math.PI / 180;
    return {
      t: Date.parse(s.time),
      temp: i.air_temperature,
      wind: i.wind_speed,
      dir: i.wind_from_direction,
      // Direction the air moves toward: east and north components in m/s.
      u: -i.wind_speed * Math.sin(rad),
      v: -i.wind_speed * Math.cos(rad),
      cloud: i.cloud_area_fraction,
      precip: precip || 0,
      symbol,
    };
  });
}

export async function loadForecasts(points, { concurrency = 6, onProgress } = {}) {
  const out = new Map();
  const urlFor = (p) => `${API}?lat=${p.lat.toFixed(4)}&lon=${p.lon.toFixed(4)}`;
  // One request first: if the API can't be reached at all (offline, or a page
  // that may not fetch from other hosts), give up at once instead of 48 times.
  try {
    const res = await fetch(urlFor(points[0]));
    if (res.ok) out.set(points[0].id, parse(await res.json()));
  } catch (e) {
    return out;
  }
  let next = 1, done = 1;
  async function worker() {
    while (next < points.length) {
      const p = points[next++];
      try {
        const res = await fetch(urlFor(p));
        if (res.ok) out.set(p.id, parse(await res.json()));
      } catch (e) { /* one missing point leaves a gap, not a broken map */ }
      done++;
      if (onProgress) onProgress(done, points.length);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}

// The saved snapshot in data/snapshot.json, used when the live API can't be
// reached: [unix seconds, temp, wind, direction, cloud, precip, symbol].
export function fromSnapshot(json) {
  const out = new Map();
  let at = Infinity;
  for (const id in json.points) {
    out.set(id, json.points[id].map(([t, temp, wind, dir, cloud, precip, symbol]) => {
      const rad = dir * Math.PI / 180;
      return { t: t * 1000, temp, wind, dir, u: -wind * Math.sin(rad), v: -wind * Math.cos(rad), cloud, precip, symbol };
    }));
    at = Math.min(at, json.points[id][0][0] * 1000);
  }
  return { forecasts: out, at };
}

// Conditions at `time`, interpolated between the surrounding forecast steps.
export function sample(series, time) {
  if (!series || !series.length) return null;
  if (time <= series[0].t) return series[0];
  for (let k = 1; k < series.length; k++) {
    const b = series[k];
    if (b.t < time) continue;
    const a = series[k - 1];
    const f = (time - a.t) / (b.t - a.t);
    const mix = (x, y) => x + (y - x) * f;
    const u = mix(a.u, b.u), v = mix(a.v, b.v);
    const wind = Math.hypot(u, v);
    return {
      t: time,
      temp: mix(a.temp, b.temp),
      u, v, wind,
      dir: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360,
      cloud: mix(a.cloud, b.cloud),
      precip: a.precip, // amount for the hour starting at a.t
      symbol: a.symbol,
    };
  }
  return series[series.length - 1];
}

export function forecastEnd(forecasts) {
  let end = Infinity;
  for (const s of forecasts.values()) end = Math.min(end, s[s.length - 1].t);
  return end;
}
