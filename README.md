# Weather Watcher

A cozy, animated weather PWA with **fast push alerts for freezes and other dangerous weather**, hosted entirely on **Cloudflare Workers** (free tier friendly).

- 🏡 Pick a fixed location on a themed map (or search), and optionally **also follow your current location**
- ❄️ Freeze alerts within ~1–2 minutes of the National Weather Service issuing them — plus a **forecast-based freeze heads-up**, because many NWS offices stop issuing Freeze Warnings after the growing season ends
- ⛈️ Choose which alerts you get: freeze, winter storms, severe storms, flooding, heat, tropical, wind/fire, other emergencies
- 🎨 Themes that **match the weather** (frosty, rainy, stormy, starry…) or presets: Midnight, Frost, Rainy day, Hearth, Aurora, Thunder, Dawn
- 📲 Install guidance tailored to iPhone/Android and each browser; **one-tap install on Android**
- 🇺🇸 🇲🇽 US and Mexico (and anywhere else) — the provider switches automatically and invisibly

## How the data works

| Location | Forecast | Current conditions | Alerts |
| --- | --- | --- | --- |
| United States | Open-Meteo (HRRR/NBM) overlaid with the **official NWS forecast** | Live **NWS station observations** | **NWS** official alerts, checked every minute + forecast freeze heads-up |
| Mexico / elsewhere | Open-Meteo (ECMWF/GFS/ICON best-match) | Open-Meteo | **NOAA National Hurricane Center** + forecast-derived freeze, heat, heavy rain, wind, hail & snow |

The app decides coverage by asking NWS itself (`/points` returns 404 outside the US). Everything is normalized to one format, so the UI and notifications look identical everywhere.

## Architecture

```
public/            Static PWA (vanilla JS, no build step) served by Workers Static Assets
  sw.js            Service worker: offline shell + push notifications
  js/              App modules (dashboard, sky animations, themes, install guide, map picker…)
src/               Cloudflare Worker (TypeScript)
  index.ts         API routes + dynamic manifest + cron entry
  notify.ts        Alert loop (runs every minute via Cron Trigger)
  push.ts          Web Push (VAPID + aes128gcm) using only WebCrypto
  providers/       nws.ts, openmeteo.ts, nhc.ts
  alerts.ts        Forecast-derived alerts (freeze, heat, rain, wind…)
schema.sql         D1 tables: devices, sent (dedupe), cache
```

**Why a cron, and no "keep-alive":** Workers don't sleep or need waking — a Cron Trigger simply invokes the `scheduled()` handler on time. It runs every minute: official alerts are checked each run (so a Freeze Warning lands within minutes), forecast checks every 15 minutes. Each unique location is queried once per run no matter how many devices watch it, and every alert is sent to a device at most once (`sent` table).

## Setup

```bash
npm install
npx wrangler login                      # opens Cloudflare in your browser
npx wrangler d1 create weather-watcher  # copy the database_id into wrangler.jsonc
npm run db:init:remote
node scripts/generate-vapid.mjs         # put the public key in wrangler.jsonc "vars"
npx wrangler secret put VAPID_PRIVATE_JWK   # paste the private JWK
npm run deploy
```

Then set `VAPID_SUBJECT` in `wrangler.jsonc` to your deployed URL (e.g. `https://weather-watcher.<you>.workers.dev`) and deploy again.

### Local development

```bash
node scripts/generate-vapid.mjs --dev-vars   # writes .dev.vars (gitignored)
echo DEV_MODE=1 >> .dev.vars                 # enables /api/dev/cycle to run one alert cycle on demand
npm run db:init:local
npm run dev                                  # http://localhost:8787
```

## Platform notes

- **iPhone:** push notifications for web apps only work after **Add to Home Screen** (iOS 16.4+). The app walks users through this.
- **Home-screen name/icon** are captured when the app is installed. The in-app name changes instantly; renaming the home-screen icon means re-adding it (on iPhone you can type any name in the Add to Home Screen sheet).
- **Current location** updates whenever the app is opened (web apps can't track location in the background). Turn it off to use only the fixed location.
- **Free plan limits:** a Worker cron invocation can make 50 outbound requests on the free plan, which comfortably covers a household's worth of devices/locations. For many users, the $5 Workers Paid plan raises this to 1,000.

## Credits

Forecasts: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0) · Alerts & observations: [NOAA / National Weather Service](https://www.weather.gov/) · Tropical: [NOAA NHC](https://www.nhc.noaa.gov/) · Maps: [OpenFreeMap](https://openfreemap.org/), © OpenStreetMap contributors · Map engine: [MapLibre GL JS](https://maplibre.org/) · Font: Nunito (OFL)
