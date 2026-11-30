# How Weather Watcher uses data

This is the exact path every number takes: where it comes from, how it's transformed, where it's cached, what turns it into a notification, what each screen shows, and what is stored about you.

- [1. Sources](#1-sources)
- [2. Choosing a provider (US vs. elsewhere)](#2-choosing-a-provider-us-vs-elsewhere)
- [3. Building one forecast](#3-building-one-forecast)
- [4. Alerts](#4-alerts)
- [5. Push notifications (the cron loop)](#5-push-notifications-the-cron-loop)
- [6. What each screen shows](#6-what-each-screen-shows)
- [7. Caching and freshness](#7-caching-and-freshness)
- [8. What is stored, and what is shared](#8-what-is-stored-and-what-is-shared)

All values travel in metric (°C, mm, km/h, hPa) and are converted to the user's unit only at display time (`public/js/format.js`). With units on **Auto**, the place on screen decides (°F for US places, °C elsewhere): viewing "Near me" in Mexico shows °C even if home is in the US. Notifications always use the home place's unit. Times are epoch milliseconds and are always formatted in the **location's** time zone, not the phone's.

---

## 1. Sources

| Source | Endpoint | Used for | Where |
| --- | --- | --- | --- |
| **Open-Meteo forecast** (CC BY 4.0, no key) | `api.open-meteo.com/v1/forecast` | Base forecast everywhere: current conditions, 7 days hourly, 10 days daily | `src/providers/openmeteo.ts` |
| **NWS points** (public domain) | `api.weather.gov/points/{lat},{lon}` | Decides US coverage; gives the forecast grid, time zone, nearest city and station list | `src/providers/nws.ts` |
| **NWS hourly forecast** | `/gridpoints/{wfo}/{x},{y}/forecast/hourly` | Official hourly temperature, rain chance, sky (US only) | `nws.ts → applyNwsForecast` |
| **NWS 12-hour forecast** | `/gridpoints/{wfo}/{x},{y}/forecast` | Official daily highs/lows, day text (US only) | same |
| **NWS observations** | `/stations/{id}/observations/latest` | Measured current temperature, humidity, dew point, conditions (US only) | same |
| **NWS active alerts** | `/alerts/active?point={lat},{lon}&status=actual` | Official watches, warnings, advisories (US only) | `nws.ts → nwsAlerts` |
| **NOAA National Hurricane Center** | `nhc.noaa.gov/CurrentStorms.json` | Active Atlantic + East Pacific storms (non-US places, e.g. Mexico) | `src/providers/nhc.ts` |
| **Open-Meteo geocoding** | `geocoding-api.open-meteo.com/v1/search` | City search in the location picker | `src/geocode.ts` |
| **OpenStreetMap Nominatim** | `nominatim.openstreetmap.org/reverse` | Naming a dropped pin / GPS position outside the US | `src/geocode.ts` |
| **OpenFreeMap** | `tiles.openfreemap.org/styles/{fiord,positron}` | Map tiles in the location picker and Alerts tab (loaded by the browser) | `public/js/location.js`, `settings.js` |

The Worker identifies itself to NWS, NHC and Nominatim with a generic User-Agent (`WeatherWatcher-PWA/1.0 (self-hosted weather alerts)`). An optional `CONTACT` variable can append a contact string; nothing personal is sent by default.

## 2. Choosing a provider (US vs. elsewhere)

`resolvePlace()` in `src/weather.ts` asks **NWS itself**: `GET /points/{lat},{lon}`.

- **200** → the place is covered by NWS (`us: true`). The grid id, time zone, nearest city and observation-station URL are cached for 30 days.
- **404** → not covered (e.g. Mexico) → `us: false`. Also cached.
- **Any other error** (NWS hiccup) → fall back to the country code from geocoding (`US`, `PR`, `GU`, `VI`, `AS`, `MP` count as US). Not cached, so it's retried next time.

The decision is stored with the saved place, so the cron never re-detects it. Everything downstream is provider-agnostic: the UI and notifications can't tell which service answered.

| | US | Elsewhere (Mexico, etc.) |
| --- | --- | --- |
| Current conditions | NWS station observation (if fresh), else Open-Meteo | Open-Meteo |
| Hourly | Open-Meteo, overlaid with NWS hourly | Open-Meteo |
| Daily | Open-Meteo, overlaid with NWS highs/lows | Open-Meteo |
| Official alerts | NWS | NHC tropical storms |
| Forecast-derived alerts | Freeze heads-up (optional) | Freeze, heat, heavy rain, wind, hail, snow |

## 3. Building one forecast

`getWeather()` (`src/weather.ts`) produces one normalized `Weather` object (`src/types.ts`).

### 3a. Open-Meteo base (every place)

Request: `timezone=auto`, `timeformat=unixtime`, `forecast_days=10`, `wind_speed_unit=kmh`, with:

- **current**: temperature, relative humidity, apparent temperature, is-day, precipitation, weather code, cloud cover, sea-level pressure, wind speed/direction/gusts, dew point
- **hourly** (first **168 hours** from one hour ago are kept): temperature, apparent temperature, precipitation probability, precipitation, weather code, is-day, gusts
- **daily** (10 days): weather code, max/min temperature, max apparent temperature, sunrise, sunset, max UV, precipitation sum, max precipitation probability, max gusts

Open-Meteo picks the best regional model automatically (HRRR/NBM in the US; ECMWF/GFS/ICON blends elsewhere).

### 3b. NWS overlay (US only)

`applyNwsForecast()` fetches three things in parallel; each one that fails is skipped and Open-Meteo's value stays:

1. **Hourly forecast** → for each NWS hour that matches an Open-Meteo hour exactly, replace **temperature**, **precipitation probability**, and **weather code** (the NWS icon slug such as `skc`, `bkn` or `tsra` is mapped to a WMO code).
2. **12-hour periods** → a **daytime** period sets that date's **high**, weather code, rain chance and short text. A **night** period that starts on date D sets the **low of D+1** (the overnight low lands on the morning it happens).
3. **Latest observation** → the three nearest stations are queried and the **freshest** reading with a temperature is used, if it is **under 90 minutes old**. It replaces current **temperature**, **humidity**, **dew point**, **weather code** and the **label** (e.g. "Clear"). Feels-like uses the station's wind chill or heat index; if neither applies, it keeps Open-Meteo's feels-like offset applied to the measured temperature.

### 3c. Units of truth used by the app

- **Hourly temperatures** drive the sentence, the High/Tonight chips, the clothesline, the freeze checks and the Week parts-of-day.
- **Daily highs/lows** drive the quilt patches and the Week day cards.
- The **current** block drives the window scene, the mood, the hanging tag and the notebook.

## 4. Alerts

### 4a. Official — NWS (US)

From `/alerts/active?point=…`, each feature is kept only if:

- `status` is `Actual` and `messageType` is not `Cancel`
- its `ends`/`expires` time hasn't passed
- it isn't a marine product (small craft, gale, hazardous seas, rip current, high surf, etc.)

Then it is normalized:

| Field | How |
| --- | --- |
| `category` | From the event name: tropical → freeze (incl. frost, wind chill, extreme cold) → winter → heat → flood → severe (tornado, thunderstorm) → wind/fire/fog/smoke → other. Order matters ("Wind Chill" is freeze, not wind). |
| `severity` | NWS severity, lower-cased (`unknown` → `minor`) |
| `warning` | Event contains "Warning" or "Emergency", or severity is Extreme. Warnings break through quiet hours. |
| `summary` | The `* WHAT…` and `* WHEN…` lines of the description; falls back to the NWS headline. Max 240 chars. |
| `update` / `refs` | `messageType` Update and the ids it references, so updates aren't sent as new alerts |

### 4b. Official — NHC (non-US)

Active storms within **650 km** (hurricanes) or **450 km** (everything else) of the place, excluding post-tropical systems. Hurricanes are `extreme`; tropical/subtropical storms are `severe` (and a `warning` within 300 km); depressions are `moderate`. The id includes the classification, so an upgrade (TS → HU) alerts again.

### 4c. Forecast-derived (`src/alerts.ts`)

**Freeze (every place):**

- Look at the hourly forecast for the next **36 hours**. The first hour at or below the user's **freeze line** (default 32°F, choosable 25–36°F) starts the freeze window; it continues while temperatures stay within 0.25°C of the line.
- The **low** and its hour, the **number of hours** below the line, and the **night** it belongs to (a freeze starting after midnight belongs to the previous evening) are recorded.
- A low at or below **25°F (−3.9°C)** is a **hard freeze**, with a separate id, so an ordinary freeze already announced escalates once if it worsens.
- Id: `fz:{place}:{night}:{line}` or `hfz:{place}:{night}`, so each night alerts at most once per threshold.

**Other hazards (non-US only, today before 6 PM local and tomorrow):**

| Hazard | Trigger (daily values) | Category |
| --- | --- | --- |
| Extreme heat | feels-like max ≥ 40°C or max ≥ 39°C | heat |
| Heavy rain | precipitation ≥ 50 mm | flood |
| Damaging wind | gusts ≥ 75 km/h | wind |
| Severe storms | weather code 96/99 (thunderstorm with hail) | severe |
| Snow | weather code 71–77, 85, 86 | winter |

### 4d. What the app shows vs. what it sends

`/api/weather` returns official alerts plus forecast-derived ones, but **hides a forecast alert when an official alert of the same category is active** (no "Freeze tonight" next to an NWS Freeze Warning). The cron applies the same rule before sending.

## 5. Push notifications (the cron loop)

`src/notify.ts`, run by a Cron Trigger **every minute**. Workers don't sleep; the cron just invokes the handler.

1. Load every device with notifications on. None → stop.
2. For each device, collect its places: the **home** place, plus its **current** place if follow-me is on, the position is under 7 days old, and it is more than 8 km from home.
3. De-duplicate places to a 0.01° (~1 km) grid and query each unique place **once**:
   - **US places: NWS alerts every minute.**
   - Non-US places: NHC every 5 minutes.
   - Forecast (for derived alerts): every 15 minutes, from a 5-minute cache.
4. For each device × place × alert, skip it if:
   - it was already sent to this device (`sent` table), or
   - the device turned that category off, or
   - it's in the "other" category and isn't a warning/severe/extreme, or
   - it's a forecast freeze for a US place and "Forecast heads-up" is off, or
   - a hard-freeze alert for the same night was already sent (no milder follow-up), or
   - it's an **NWS update** to an alert this device already got. That update is recorded silently so the chain stays de-duplicated.
5. **Quiet hours** (if enabled) hold non-warnings until they end; warnings always go through. **Forecast heads-ups** only go out between 7 AM and 9 PM local, unless the hazard starts within 8 hours. Held alerts aren't recorded, so they're retried next cycle.
6. Send at most **4 per device per cycle**. Payloads are encrypted end-to-end (RFC 8291 `aes128gcm`, VAPID-signed) to the browser's push service (Apple, Google, Mozilla):
   - **Urgency** is `high` for warnings and freeze alerts.
   - **TTL** is the time until the alert ends, clamped to 1–24 hours (6 hours if unknown).
   - A **404/410** response means the subscription is gone, so the endpoint is cleared.
7. Daily at 10:07 UTC: delete `sent` rows older than 21 days and expired cache rows.

Typical latency for an NWS alert is about 1–2 minutes: up to 1 minute until the next cron run, plus seconds for push delivery.

## 6. What each screen shows

All in `public/js/dashboard.js` unless noted. "Line" means the user's freeze line.

### Today

| Element | Data and rule |
| --- | --- |
| **Window scene** (`scene.js`) | Current weather code, day/night, temperature vs. line, and mood. Sky gradient by day/night × clear/cloudy/wet/snowy; sun or moon only when clear or partly cloudy; snowy ground and sill when snowing or at/below the line; frost on the glass at/below the line (or in Snowed In); condensation when ≤ 7°C; droplets and rain when wet; lightning for thunderstorms; stars at night when clear. |
| **Mood** (`themes.js`) | Snowed In if snowing, sleeting or current temp ≤ max(line, 0.5°C); Rainy Window if raining or storming; Fireside at night below 10°C; Linen in daytime when clear or partly cloudy and above 4°C; otherwise Lamplight. A pinned mood overrides this. |
| **Home / Near me** | With follow-me on, a switch on Today and Week picks which place every number comes from. Switching shows that place's saved forecast or a loader, never the other place's data, and a late response for the place you just left is discarded. The location pill reads "Near {place}" and, when tapped, says it edits the fixed home place. |
| **Hanging tag** | Current temperature, condition label (the NWS station text when available) and feels-like. |
| **Sentence** | Before 3 PM: the warmest hour in the next 10 hours ("Warming to 64° by 4pm"). From 3 PM to 4 AM: tonight's low ("Dipping to 42° by dawn"). During an imminent freeze: the freeze low and its hour. |
| **High chip** | Before 5 PM: the warmest of the current temperature and today's remaining hourly temperatures, so it matches the sentence and tags. After 5 PM: tomorrow's daily high, labelled "Tomorrow". |
| **Tonight chip** | The coldest hourly temperature from now until the next 10 AM that's at least 6 hours away. It never includes a low that already happened. |
| **Pinned notes** | Alerts from `/api/weather`. Orange tack = official, gold tack = forecast heads-up. Tap for the full description and instructions. |
| **Freeze watch** | (1) Any hour in the next 36 h at/below the line → **imminent**: the "Before bed" checklist, the freeze sentence and a thaw note (the first hour back above the line). (2) Otherwise any later daily low at/below the line → "Freeze possible {day}". (3) Otherwise "All clear", showing the **coldest temperature still ahead** (all future hourly temps, then daily lows beyond them) and how far above the line it is. Past lows never count. |
| **Clothesline** | Hourly from now until about 9 AM tomorrow (8–24 hours out). Seven tags spread evenly, then nudged so the **warmest and coldest hours** are always shown. Line height follows temperature. Tag color: icy with a white rim at/below the line, pale blue within 8°F above it, lavender up to 50°F, warm above. A rain chance of 30% or more is printed on the tag. |
| **Quilt preview** | Daily highs for 7 days, color-bucketed in °F: ≤40 frost, ≤52 cool, ≤62 lavender, ≤71 cream, ≤79 amber, warmer ember. White rim if that day's low reaches the line (for today, only hours still ahead count). |
| **Notebook** | Current wind (gusts shown if 8+ km/h above the wind), humidity and dew point, today's sunrise/sunset, UV, rain amount or chance, cloud cover, pressure. |
| **Before bed** | Shown only during an imminent freeze, if enabled. Items come from settings; checks are saved on the device per freeze night. |

### Week

- **Quilt**: 10 daily patches, same colors and rim rule.
- **Day story** for the selected patch:
  - Headline: temperature word from the high (Hot ≥32°C, Warm ≥26, Mild ≥18, Cool ≥10, Chilly ≥2, else Freezing) + sky word.
  - The NWS short text when it's brief, otherwise the condition label.
  - Rain chance.
  - **Parts of day** from hourly data where available: morning 6–11, afternoon 12–17, evening 18–21, overnight 22–05. Each shows the worst weather code, the high (or the low overnight).
  - Chips for rain amount, gusts, UV and sun times.
- **Freeze note**: freeze expected/possible, or the coldest temperature still ahead.

### Alerts tab (`settings.js`)

Notification status, alert categories, freeze line (25/28/32/34/36°F), forecast heads-up, checklist editor, quiet hours, place (with a mini map), follow-me, mood, animations, units, app name. Changes to anything the server needs are synced (debounced) if notifications are on.

## 7. Caching and freshness

### Server (D1 `cache` table; the Cache API is a no-op on workers.dev)

| Key | Contents | TTL |
| --- | --- | --- |
| `wx:{lat2},{lon2}` | Normalized forecast for a ~1 km grid cell | 5 min |
| `pt:{lat2},{lon2}` | NWS coverage, grid, time zone, city | 30 days |
| `st2:{grid}` | Three nearest observation stations | 7 days |
| `nhc:storms` | Active tropical storms | 10 min |
| `geo:{query}` | City search results | 7 days |
| `rev:{lat2},{lon2}` | Reverse-geocoded place name | 30 days |

Alerts themselves are **not** cached: every `/api/weather` call and every cron run fetches them fresh.

### Client

- Each place's last forecast is saved in `localStorage` (`ww.wx.{lat},{lon}`) and shown instantly on open.
- It's refetched when the app opens and the forecast is over 5 minutes old, every 10 minutes while the app is visible, and on pull-to-refresh (the lantern).
- The service worker keeps the app shell for offline use. It never caches `/api/*`, and it fetches app code network-first so deploys show up immediately.

## 8. What is stored, and what is shared

### On the server (Cloudflare D1)

Only for devices that turned **notifications on**:

| Table | Data |
| --- | --- |
| `devices` | `id` = SHA-256 of a random token generated on the device (the raw token is never stored). Push endpoint and its public keys. Preferences: unit, alert categories, freeze line, forecast heads-up, quiet hours. **Home place**: latitude/longitude rounded to 4 decimals (~11 m), name, country, US flag, time zone. **Current place** and when it was last seen: only if follow-me is on (updated when the app is opened). Created/updated times. |
| `sent` | Device id + alert id + time, for de-duplication. Deleted after 21 days. |
| `cache` | Forecasts, place names and station lists keyed by rounded coordinates, not by person. |

No accounts, names, emails or phone numbers. Turning notifications off clears the push endpoint; the cron then ignores the row. Cloudflare's Workers observability (enabled in `wrangler.jsonc`) keeps request logs, which include the coordinates in `/api/weather` URLs, for its retention period.

### On the phone (`localStorage` + service-worker cache)

Settings (place, mood, units, alert choices, checklist), the device token, cached forecasts, checklist ticks per night, the last mood, the last known current location (follow-me only), and install/promo dismissal times.

### Sent to third parties

| Recipient | What | When |
| --- | --- | --- |
| Open-Meteo | Coordinates (4 decimals); city search text | Forecast fetches; location search |
| NWS (`api.weather.gov`) | Coordinates (4 decimals) | US forecast, observations, alerts, coverage check |
| NHC | Nothing user-specific (one shared feed) | Non-US places |
| Nominatim (OpenStreetMap) | Coordinates of a dropped pin or GPS fix | Naming a non-US position only (US names come from NWS) |
| OpenFreeMap | Map tile requests from your browser (reveal the map area viewed) | When a map is shown |
| Apple / Google / Mozilla push services | An **encrypted** payload they can't read, plus timing metadata | When an alert is sent |
