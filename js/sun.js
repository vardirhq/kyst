// Sun position, accurate to a fraction of a degree, which is plenty for
// lighting a map. Based on the low-precision formulas in the Astronomical
// Almanac.

const RAD = Math.PI / 180;

export function sunElevation(time, lat, lon) {
  const d = time / 86400000 - 10957.5; // days since J2000.0 (2000-01-01 12:00 UTC)
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = 18.697374558 + 24.06570982441908 * d; // hours
  const ha = ((gmst * 15 + lon) * RAD) - ra;
  const s = Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Sunlight on the ground: none until the sun is nearly up, full a few
// degrees above the horizon. In the polar night, with the sun below the
// horizon all day, this stays at 0.
export const daylight = (el) => smooth(-2, 4, el);

// The dim blue light of twilight, civil and nautical: from the sun 12°
// below the horizon until it is up. Also the polar night's midday.
export const blueHour = (el) => smooth(-12, -2, el);

// Warm light where the sun is right at the horizon, rising or setting.
export const sunGlow = (el) => Math.max(0, 1 - Math.abs(el - 0.5) / 3);

// Start of the calendar day in Norway containing `time`, as a UTC timestamp.
export function osloDayStart(time) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(time));
  const get = (t) => +parts.find((p) => p.type === t).value;
  const localAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  const offset = localAsUtc - Math.floor(time / 60000) * 60000;
  return Date.UTC(get('year'), get('month') - 1, get('day')) - offset;
}

// Sunrise and sunset for the Norwegian calendar day containing `time`.
// Returns { rise, set } (timestamps or null), or { polarNight } / { midnightSun }.
export function sunTimes(time, lat, lon) {
  const start = osloDayStart(time);
  const step = 2 * 60000;
  const H = -0.833;
  let prev = sunElevation(start, lat, lon);
  let rise = null, set = null, max = prev, min = prev;
  for (let t = start + step; t <= start + 86400000; t += step) {
    const el = sunElevation(t, lat, lon);
    if (prev < H && el >= H && rise === null) rise = t;
    if (prev >= H && el < H) set = t;
    max = Math.max(max, el); min = Math.min(min, el);
    prev = el;
  }
  if (max < H) return { polarNight: true, maxElevation: max };
  if (min >= H) return { midnightSun: true };
  return { rise, set };
}
