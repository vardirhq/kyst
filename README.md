# Kyst

The Norwegian coast, right now: wind, rain, snow, cloud and light along the whole coast from Lindesnes to Nordkapp, drawn live from real forecasts.

- **Light** follows the real sun: day, twilight, night and polar night, computed for every point on the map.
- **Wind** streams over the sea near the coast, interpolated between 48 forecast points and coloured by strength, from faint for calm air to orange for gales.
- **Rain and snow** (blue streaks and white flakes) fall around the places that have them; **cloud cover** veils the map.
- **Time slider**: drag or press play to watch the next 48 hours.
- **Towns**: click one for its 48-hour strip with temperature, rain, wind, night and sunrise and sunset (or polar night).
- **Zoom**: scroll or pinch to zoom, drag to move.
- Norwegian by default, English for browsers not set to Norwegian; `?lang=en` or `?lang=no` to choose.

Static site: plain HTML, CSS and ES modules, no build step and no server. Open it through any static server:

```sh
python3 -m http.server 8000
```

## Structure

```
index.html        Page and controls
style.css         Styles
js/app.js         State, layout, labels, time, zoom and pan
js/map.js         Projection and the static layer: sea, land, sunlight, clouds, graticule
js/flow.js        Wind streaks, rain and snow
js/panel.js       Town panel and 48-hour strip
js/weather.js     MET Norway Locationforecast client
js/sun.js         Sun elevation, sunrise and sunset
js/places.js      Towns and offshore forecast points
js/i18n.js        Norwegian and English text, weather symbol names
data/coast.json   Simplified coastlines
```

## Data

- Weather: [MET Norway Locationforecast 2.0](https://api.met.no/weatherapi/locationforecast/2.0/documentation), licensed under [NLOD 2.0 and CC BY 4.0](https://api.met.no/doc/License). The page credits MET Norway as the licence requires. Each visit makes one request per forecast point (48), and the browser cache honours MET's `Expires` headers. If traffic grows, put a small caching proxy in front, as MET's [terms of service](https://api.met.no/doc/TermsOfService) ask.
- Map: [Natural Earth](https://www.naturalearthdata.com/) 1:10m countries, public domain, simplified and clipped.

## Publishing

Push to `main` deploys with GitHub Actions (`.github/workflows/deploy-pages.yml`). One-time setup: in the repository settings, set **Settings → Pages → Source** to **GitHub Actions**.
