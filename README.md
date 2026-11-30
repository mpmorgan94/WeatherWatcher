# Weather Watcher

A cozy weather PWA with **fast push alerts for freezes and other dangerous weather**, hosted entirely on **Cloudflare Workers** (free-tier friendly).

**Live:** https://weather-watcher.mpmorgan94.workers.dev

## Hearthside design

Weather seen from a warm window. Lamplit navy, frosted glass, stitched fabric cards and hand-lettered numbers.

- **The window**: an arched window showing the real weather outside. Sun or moon, stars, clouds, rain streaks and droplets on the glass, lightning, snowy hills, frost and a snowcapped sill at freeze temperatures.
- **Hanging tag** with the current temperature, next to a lettered sentence ("Clear and calm. Dipping to 42° by dawn.").
- **Five moods**, chosen by the weather or pinned: *Lamplight* (calm), *Snowed In* (freezing/snow), *Rainy Window* (rain/storms), *Fireside* (chilly evenings), *Linen* (bright, mild days; the one light mood).
- **Pinned notes** for alerts: an orange tack for official warnings, a gold tack for forecast heads-ups.
- **Clothesline**: hourly tags through tomorrow morning. The line sags as it cools, and tags at or below your freeze line turn icy.
- **Temperature quilt**: a 7-day preview on Today; the **Week** tab has 10 days with a story for each, including morning/afternoon/evening/overnight.
- **"Before bed"** freeze-prep checklist on freeze nights (editable).
- **Alerts tab**: lamp-style switches, a freeze-line slider (25–36°F), quiet hours, place with a mini map, follow-me, mood, units, app name.
- **Cat companions**: Pepper sits on the windowsill and reacts to the weather (scarf in snow, pawing at rain, curled by the fire, sprawled in the sun). Biscuit hangs from the coldest clothesline tag. Mochi naps on the quilt. Smudge peeks over the notebook and bats a ball of yarn whose thread becomes the card's stitching. Tap a cat to pet it. During an official warning only Pepper stays, sitting alert. You can turn them off in Alerts › Display.
- **Window Cat app icon**: Pepper on the sill under the moon.
- A lantern for pull-to-refresh, a steaming mug while loading, no page zoom on phones.

## Alerts

- **US**: official National Weather Service alerts, checked **every minute**, so a Freeze Warning reaches the phone in about 1–2 minutes.
- **Forecast freeze heads-up**: many NWS offices stop issuing Freeze Warnings after the growing season ends, so the app also alerts from the forecast when tonight drops to your freeze line.
- **Mexico / elsewhere**: NOAA National Hurricane Center storms, plus forecast-derived freeze, heat, heavy rain, wind, hail and snow.
- Pick categories: freeze, winter storms, severe storms, flooding, heat, hurricanes, wind/fog/fire, other emergencies. Quiet hours hold gentle alerts, but warnings always come through.
- iPhone needs **Add to Home Screen** (iOS 16.4+) for push; the app walks people through installing on each phone and browser, with one-tap install on Android.

## How the data works

| Location | Forecast | Current conditions | Alerts |
| --- | --- | --- | --- |
| United States | Open-Meteo (HRRR/NBM), overlaid with the **official NWS forecast** | Live **NWS station observations** (freshest of the 3 nearest, < 90 min old) | **NWS** official alerts every minute + forecast freeze heads-up |
| Mexico / elsewhere | Open-Meteo (ECMWF/GFS/ICON best match) | Open-Meteo | **NOAA NHC** + forecast-derived hazards |

The app decides coverage by asking NWS itself (`/points` returns 404 outside the US). Everything is normalized to one format, so the UI and notifications look identical everywhere.

📄 **[docs/DATA.md](docs/DATA.md)** explains exactly how data is used:
- every source and field, and how the NWS overlay works;
- the alert rules and the push loop;
- how each number on screen is computed (chips, freeze watch, clothesline, quilt);
- caching;
- what's stored and what's shared.

## Architecture

```
public/               Static PWA (vanilla JS modules, no build step), served by Workers Static Assets
  index.html          Shell: top bar, view, dock, lantern
  sw.js               Service worker: offline shell, push notifications, notification taps
  css/app.css         Hearthside styles and the five mood palettes
  js/main.js          Routing (#today, #week, #alerts), data refresh, follow-me
  js/dashboard.js     Today + Week screens (tag, sentence, freeze watch, clothesline, quilt, notebook)
  js/scene.js         The window scene for the current weather
  js/sky.js           Animated rain/snow/stars/lightning inside the window
  js/themes.js        Moods and the "match the weather" rules
  js/cats.js          Cat companions (SVG + CSS animation, petting)
  js/settings.js      Alerts tab
  js/location.js      Location picker + map (MapLibre + OpenFreeMap)
  js/install.js       Install guidance per phone/browser
  js/push.js          Push subscription
  js/gestures.js      Pull-to-refresh lantern, zoom lock
  vendor/             MapLibre GL, Nunito + Fraunces fonts (self-hosted)
src/                  Cloudflare Worker (TypeScript)
  index.ts            API routes, dynamic manifest, cron entry
  weather.ts          Provider routing (US vs. elsewhere)
  providers/          nws.ts, openmeteo.ts, nhc.ts
  alerts.ts           Forecast-derived alerts (freeze, heat, rain, wind…)
  notify.ts           Alert loop (every minute)
  push.ts             Web Push (VAPID + aes128gcm) using only WebCrypto
  devices.ts          Device registration + validation
  geocode.ts          Search + reverse geocoding
schema.sql            D1 tables: devices, sent (dedupe), cache
docs/DATA.md          How data is used, end to end
```

**Why a cron, and no "keep-alive":** Workers don't sleep or need waking. A Cron Trigger simply invokes `scheduled()` on time. It runs every minute: official alerts are checked each run, forecast checks every 15 minutes. Each unique location is queried once per run no matter how many devices watch it, and every alert reaches a device at most once.

### API

| Route | Purpose |
| --- | --- |
| `GET /api/weather?lat&lon&unit&fz` | Normalized forecast + alerts for a place (`fz` = freeze line in °F) |
| `GET /api/geocode?q=` | City search |
| `GET /api/reverse?lat&lon` | Name for a coordinate |
| `POST /api/device` / `DELETE /api/device` | Register/update or remove a device (push subscription, prefs, places) |
| `POST /api/test` | Send a test notification to this device |
| `GET /api/config` | VAPID public key |
| `GET /manifest.webmanifest?name=` | Manifest with the user's chosen app name |

## Setup

```bash
npm install
npx wrangler login                      # opens Cloudflare in your browser
npx wrangler d1 create weather-watcher  # copy the database_id into wrangler.jsonc
npm run db:init:remote
node scripts/generate-vapid.mjs --json  # public key → wrangler.jsonc "vars"; keys saved to vapid-keys.json (gitignored)
npx wrangler secret put VAPID_PRIVATE_JWK   # paste the private JWK
npm run deploy
```

Then set `VAPID_SUBJECT` in `wrangler.jsonc` to your deployed URL and deploy again.

### Local development

```bash
node scripts/generate-vapid.mjs --dev-vars   # writes .dev.vars (gitignored)
echo DEV_MODE=1 >> .dev.vars                 # enables GET /api/dev/cycle to run one alert cycle on demand
npm run db:init:local
npm run dev                                  # http://localhost:8787
```

Other scripts: `npm run typecheck`, `npm run icons` (re-render app icons), `npm run vendor` (re-copy MapLibre and fonts from `node_modules`).

## Tests

```bash
npm test            # 227 offline tests (no network): worker logic, alert loop, API, screens
npm run test:live   # 73 live data checks against the deployed app (real NWS / Open-Meteo / NHC)
LIVE_URL=http://localhost:8787 npm run test:live   # point the live checks at local dev instead
```

| Suite | What it proves |
| --- | --- |
| `tests/worker/push.test.ts` | Web Push payloads decrypt with the reference `http_ece` library; VAPID JWTs verify; 404/410 handling; key rotation |
| `tests/worker/nws.test.ts` | Alert filtering (cancels, tests, expired, marine), categories, summaries, updates; the NWS overlay (°F→°C, night lows → next morning, freshest station, stale obs ignored, outages) |
| `tests/worker/alerts.test.ts` | Freeze detection, "night of" wording, hard-freeze escalation, freeze-line ids; non-US hazard thresholds at their exact boundaries; NHC distances and upgrades |
| `tests/worker/devices-weather.test.ts` | Input validation, device merge/updates, provider routing (US vs. Mexico vs. NWS outage), caching |
| `tests/worker/notify.test.ts` | The every-minute loop against real SQLite: delivered once, update chains, quiet hours, categories, max 4/cycle, gone subscriptions, retries, follow-me, forecast heads-ups and their send window, no doubling up with official alerts. Payloads are decrypted and read like a phone would. |
| `tests/worker/api.test.ts` | Every route, manifest sanitizing, bad input, clamped freeze line, no leaked errors, cron hook |
| `tests/frontend/screens.test.ts` | Renders Today/Week from data and checks the numbers agree with the data and with each other (chips = tags = freeze card = sentence), freeze nights, °C, moods, window scene, cat rules |
| `tests/live/live.test.ts` | Real data for 8 US and Mexican places is plausible and self-consistent, and matches NWS / Open-Meteo directly; endpoints, icons, service-worker files, manifest |

## Platform notes

- **iPhone:** web-app push only works after **Add to Home Screen** (iOS 16.4+).
- **Home-screen name and icon** are captured at install. The in-app name changes instantly; renaming the home-screen label means re-adding the app (on iPhone you can type any name in the Add to Home Screen sheet).
- **Current location** updates whenever the app is opened (web apps can't track location in the background). Turn follow-me off to use only the fixed place.
- **Free plan:** a cron invocation can make 50 outbound requests, plenty for a household. For many users, the $5 Workers Paid plan raises this to 1,000 and lifts CPU limits.

## Credits

Forecasts: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) · Alerts, forecasts & observations: [NOAA / National Weather Service](https://www.weather.gov/) · Tropical: [NOAA NHC](https://www.nhc.noaa.gov/) · Maps: [OpenFreeMap](https://openfreemap.org/), © OpenStreetMap contributors · Map engine: [MapLibre GL JS](https://maplibre.org/) · Fonts: Nunito and Fraunces (SIL OFL)
