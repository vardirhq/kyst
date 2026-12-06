// Norwegian first; English for browsers that are not set to Norwegian.

const STRINGS = {
  no: {
    tagline: 'Norskekysten, akkurat nå',
    snapshot: (when) => `Øyeblikksbilde fra ${when} (live-data er ikke tilgjengelig her)`,
    later: (rel) => rel,
    loading: (d, n) => `Henter vær … ${d} av ${n}`,
    loadFailed: 'Fikk ikke hentet været. Prøver igjen om litt.',
    now: 'Nå',
    inHours: (h) => (h === 1 ? 'Om 1 time' : `Om ${h} timer`),
    play: 'Spill av de neste 48 timene', pause: 'Pause',
    wind: 'Vind', windLegend: 'Vind, svak til sterk', aurora: 'Nordlys', auroraLegend: 'Nordlys', rain: 'Regn', snow: 'Snø', twilightLegend: 'Skumring',
    windiest: 'Mest vind', warmest: 'Varmest', coldest: 'Kaldest',
    ms: 'm/s', mm: 'mm',
    sunrise: 'Soloppgang', sunset: 'Solnedgang',
    polarNight: 'Mørketid: sola står ikke opp i dag.',
    midnightSun: 'Midnattssol: sola går ikke ned i dag.',
    next48: 'Neste 48 timer',
    close: 'Lukk',
    from: (d) => `fra ${d}`,
    credit: 'Vær: MET Norway · Nordlys: NOAA · Terreng: Mapzen · Steder: GeoNames · Kart: Natural Earth · Laget av',
    arctic: 'Polarsirkelen',
    hintTouch: 'Knip for å zoome, dra for å flytte',
    hintMouse: 'Rull for å zoome, dra for å flytte',
    wholeCoast: 'Hele kysten',
    title: 'Kyst — norskekysten akkurat nå',
    weekday: 'nb-NO',
  },
  en: {
    tagline: 'The Norwegian coast, right now',
    snapshot: (when) => `Snapshot from ${when} (live data isn't available here)`,
    loading: (d, n) => `Fetching weather … ${d} of ${n}`,
    loadFailed: "Couldn't fetch the weather. Trying again shortly.",
    now: 'Now',
    inHours: (h) => (h === 1 ? 'In 1 hour' : `In ${h} hours`),
    play: 'Play the next 48 hours', pause: 'Pause',
    wind: 'Wind', windLegend: 'Wind, light to strong', aurora: 'Northern lights', auroraLegend: 'Northern lights', rain: 'Rain', snow: 'Snow', twilightLegend: 'Twilight',
    windiest: 'Windiest', warmest: 'Warmest', coldest: 'Coldest',
    ms: 'm/s', mm: 'mm',
    sunrise: 'Sunrise', sunset: 'Sunset',
    polarNight: "Polar night: the sun doesn't rise today.",
    midnightSun: "Midnight sun: the sun doesn't set today.",
    next48: 'Next 48 hours',
    close: 'Close',
    from: (d) => `from ${d}`,
    credit: 'Weather: MET Norway · Aurora: NOAA · Terrain: Mapzen · Places: GeoNames · Map: Natural Earth · Made by',
    arctic: 'Arctic Circle',
    hintTouch: 'Pinch to zoom, drag to move',
    hintMouse: 'Scroll to zoom, drag to move',
    wholeCoast: 'Whole coast',
    title: 'Kyst — the Norwegian coast right now',
    weekday: 'en-GB',
  },
};

// MET symbol codes without the _day / _night / _polartwilight suffix.
const SYMBOLS = {
  clearsky: ['Klarvær', 'Clear sky'],
  fair: ['Lettskyet', 'Fair'],
  partlycloudy: ['Delvis skyet', 'Partly cloudy'],
  cloudy: ['Skyet', 'Cloudy'],
  fog: ['Tåke', 'Fog'],
  lightrain: ['Lett regn', 'Light rain'],
  rain: ['Regn', 'Rain'],
  heavyrain: ['Kraftig regn', 'Heavy rain'],
  lightrainshowers: ['Lette regnbyger', 'Light rain showers'],
  rainshowers: ['Regnbyger', 'Rain showers'],
  heavyrainshowers: ['Kraftige regnbyger', 'Heavy rain showers'],
  lightsleet: ['Lett sludd', 'Light sleet'],
  sleet: ['Sludd', 'Sleet'],
  heavysleet: ['Kraftig sludd', 'Heavy sleet'],
  lightsleetshowers: ['Lette sluddbyger', 'Light sleet showers'],
  sleetshowers: ['Sluddbyger', 'Sleet showers'],
  heavysleetshowers: ['Kraftige sluddbyger', 'Heavy sleet showers'],
  lightsnow: ['Lett snø', 'Light snow'],
  snow: ['Snø', 'Snow'],
  heavysnow: ['Kraftig snø', 'Heavy snow'],
  lightsnowshowers: ['Lette snøbyger', 'Light snow showers'],
  snowshowers: ['Snøbyger', 'Snow showers'],
  heavysnowshowers: ['Kraftige snøbyger', 'Heavy snow showers'],
};

let lang = 'no';

export function initLang() {
  try {
    const q = new URLSearchParams(location.search).get('lang');
    const saved = localStorage.getItem('kystLang');
    if (q === 'en' || q === 'no') lang = q;
    else if (saved === 'en' || saved === 'no') lang = saved;
    else if (!/^(nb|nn|no)\b/i.test(navigator.language || '')) lang = 'en';
  } catch (e) { /* keep Norwegian */ }
  return lang;
}

export function setLang(next) {
  lang = next;
  try { localStorage.setItem('kystLang', next); } catch (e) { /* not remembered */ }
}

export const getLang = () => lang;
export const t = (key, ...args) => {
  const v = STRINGS[lang][key];
  return typeof v === 'function' ? v(...args) : v;
};

export function describeSymbol(code) {
  if (!code) return '';
  const base = code.replace(/_(day|night|polartwilight)$/, '').replace(/andthunder$/, '');
  const pair = SYMBOLS[base];
  const text = pair ? pair[lang === 'en' ? 1 : 0] : base;
  return /andthunder/.test(code) ? text + (lang === 'en' ? ' and thunder' : ' og torden') : text;
}

const fmt = (opts) => new Intl.DateTimeFormat(STRINGS[lang].weekday, { timeZone: 'Europe/Oslo', ...opts });
export const clock = (time) => fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
export const dayClock = (time) => fmt({ weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);
export const shortDay = (time) => fmt({ weekday: 'short' }).format(time);
