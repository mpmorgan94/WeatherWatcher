// Deterministic weather fixtures shaped exactly like the real upstream APIs and our normalized Weather.
import crypto from 'node:crypto';

export const HOUR = 3600_000;
export const AUSTIN = { lat: 30.2672, lon: -97.7431, name: 'Austin', tz: 'America/Chicago', offsetSec: -6 * 3600 };
export const MONTERREY = { lat: 25.6866, lon: -100.3161, name: 'Monterrey', tz: 'America/Monterrey', offsetSec: -6 * 3600 };

/** Mon Nov 30 2026, 8:00 PM in Austin (CST, UTC-6). */
export const EVENING = Date.UTC(2026, 11, 1, 2, 0, 0);
/** Mon Nov 30 2026, 11:30 AM in Austin. */
export const LATE_MORNING = Date.UTC(2026, 10, 30, 17, 30, 0);
/** Tue Dec 1 2026, 3:00 AM in Austin. */
export const PRE_DAWN = Date.UTC(2026, 11, 1, 9, 0, 0);

const localMidnight = (t: number, offsetSec: number) => {
  const local = t + offsetSec * 1000;
  return local - (((local % 86400_000) + 86400_000) % 86400_000) - offsetSec * 1000;
};

/** A smooth diurnal temperature curve (°C): coldest ~6 AM, warmest ~3 PM local. */
export function diurnal(low: number, high: number, offsetSec = -6 * 3600) {
  return (t: number) => {
    const h = (((t + offsetSec * 1000) / HOUR) % 24 + 24) % 24;
    const phase = Math.cos(((h - 15) / 24) * 2 * Math.PI); // 1 at 3 PM, -1 at 3 AM
    return Math.round((low + (high - low) * (phase + 1) / 2) * 10) / 10;
  };
}

export interface FixtureOpts {
  now: number;
  place?: typeof AUSTIN;
  tempAt?: (t: number) => number;
  codeAt?: (t: number) => number;
  popAt?: (t: number) => number;
  precipAt?: (t: number) => number;
  gustAt?: (t: number) => number;
  feelsDelta?: number;
}

/** Raw Open-Meteo /v1/forecast response (timeformat=unixtime, timezone=auto, forecast_days=10). */
export function openMeteoPayload(o: FixtureOpts) {
  const place = o.place ?? AUSTIN;
  const tempAt = o.tempAt ?? diurnal(5, 18, place.offsetSec);
  const codeAt = o.codeAt ?? (() => 0);
  const popAt = o.popAt ?? (() => 0);
  const precipAt = o.precipAt ?? (() => 0);
  const gustAt = o.gustAt ?? (() => 15);
  const start = localMidnight(o.now, place.offsetSec);
  const hours = Array.from({ length: 240 }, (_, i) => start + i * HOUR);
  const isDay = (t: number) => { const h = (((t + place.offsetSec * 1000) / HOUR) % 24 + 24) % 24; return h >= 7 && h < 18 ? 1 : 0; };
  const days = Array.from({ length: 10 }, (_, i) => start + i * 86400_000);
  const dayHours = (d: number) => hours.filter((t) => t >= d && t < d + 86400_000);
  const nowHour = Math.floor(o.now / HOUR) * HOUR;
  return {
    latitude: place.lat, longitude: place.lon, utc_offset_seconds: place.offsetSec, timezone: place.tz,
    current: {
      time: Math.floor(o.now / 1000), temperature_2m: tempAt(nowHour), relative_humidity_2m: 55, apparent_temperature: tempAt(nowHour) + (o.feelsDelta ?? -2),
      is_day: isDay(o.now), precipitation: precipAt(nowHour), weather_code: codeAt(nowHour), cloud_cover: 10, pressure_msl: 1018,
      wind_speed_10m: 8, wind_direction_10m: 180, wind_gusts_10m: gustAt(nowHour), dew_point_2m: 2,
    },
    hourly: {
      time: hours.map((t) => t / 1000),
      temperature_2m: hours.map(tempAt),
      apparent_temperature: hours.map((t) => tempAt(t) + (o.feelsDelta ?? -2)),
      precipitation_probability: hours.map(popAt),
      precipitation: hours.map(precipAt),
      weather_code: hours.map(codeAt),
      is_day: hours.map(isDay),
      wind_gusts_10m: hours.map(gustAt),
    },
    daily: {
      time: days.map((d) => d / 1000),
      weather_code: days.map((d) => Math.max(...dayHours(d).map(codeAt))),
      temperature_2m_max: days.map((d) => Math.max(...dayHours(d).map(tempAt))),
      temperature_2m_min: days.map((d) => Math.min(...dayHours(d).map(tempAt))),
      apparent_temperature_max: days.map((d) => Math.max(...dayHours(d).map(tempAt)) + (o.feelsDelta ?? -2)),
      sunrise: days.map((d) => (d + 7 * HOUR) / 1000),
      sunset: days.map((d) => (d + 17.5 * HOUR) / 1000),
      uv_index_max: days.map(() => 4),
      precipitation_sum: days.map((d) => dayHours(d).reduce((a, t) => a + precipAt(t), 0)),
      precipitation_probability_max: days.map((d) => Math.max(...dayHours(d).map(popAt))),
      wind_gusts_10m_max: days.map((d) => Math.max(...dayHours(d).map(gustAt))),
    },
  };
}

/** Our normalized Weather (what /api/weather returns as `weather`), built from the same fixture. */
export function normalizedWeather(o: FixtureOpts) {
  const raw = openMeteoPayload(o);
  const place = o.place ?? AUSTIN;
  const hourly = raw.hourly.time
    .map((ts, i) => ({ t: ts * 1000, tempC: raw.hourly.temperature_2m[i], feelsC: raw.hourly.apparent_temperature[i], pop: raw.hourly.precipitation_probability[i], precipMm: raw.hourly.precipitation[i], code: raw.hourly.weather_code[i], isDay: !!raw.hourly.is_day[i], gustKph: raw.hourly.wind_gusts_10m[i] }))
    .filter((h) => h.t >= o.now - HOUR)
    .slice(0, 168);
  const daily = raw.daily.time.map((ts, i) => ({
    t: ts * 1000, date: new Date(ts * 1000 + place.offsetSec * 1000).toISOString().slice(0, 10), code: raw.daily.weather_code[i],
    maxC: raw.daily.temperature_2m_max[i], minC: raw.daily.temperature_2m_min[i], feelsMaxC: raw.daily.apparent_temperature_max[i],
    pop: raw.daily.precipitation_probability_max[i], precipMm: raw.daily.precipitation_sum[i], uv: 4,
    sunrise: raw.daily.sunrise[i] * 1000, sunset: raw.daily.sunset[i] * 1000, gustKph: raw.daily.wind_gusts_10m_max[i],
  }));
  const c = raw.current;
  return {
    lat: place.lat, lon: place.lon, tz: place.tz, offsetSec: place.offsetSec,
    current: { t: c.time * 1000, tempC: c.temperature_2m, feelsC: c.apparent_temperature, code: c.weather_code, isDay: !!c.is_day, humidity: 55, windKph: 8, windDir: 180, gustKph: c.wind_gusts_10m, pressureHpa: 1018, cloud: 10, precipMm: 0, dewC: 2 },
    hourly, daily, updated: o.now,
  };
}

/** One NWS alert feature, shaped like api.weather.gov/alerts/active. */
export function nwsFeature(p: Partial<Record<string, any>> & { id: string; event: string }) {
  return {
    properties: {
      id: p.id, event: p.event, status: p.status ?? 'Actual', messageType: p.messageType ?? 'Alert', severity: p.severity ?? 'Moderate',
      headline: p.headline ?? `${p.event} issued by NWS Austin/San Antonio`,
      description: p.description ?? '* WHAT...Sub-freezing temperatures as low as 25 expected.\n\n* WHEN...From 10 PM this evening to 9 AM CST Tuesday.\n\n* IMPACTS...Frost and freeze conditions could kill crops.',
      instruction: p.instruction ?? 'Take steps now to protect tender plants from the cold.',
      references: p.references ?? [], onset: p.onset ?? new Date(EVENING).toISOString(), effective: p.effective ?? new Date(EVENING).toISOString(),
      ends: p.ends === undefined ? new Date(EVENING + 13 * HOUR).toISOString() : p.ends, expires: p.expires ?? new Date(EVENING + 13 * HOUR).toISOString(),
      parameters: p.parameters ?? {},
    },
  };
}

/** A real Web Push subscription key pair (as a browser would create). */
export function makeSubscriber() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, p256dh: ecdh.getPublicKey().toString('base64url'), authB64: auth.toString('base64url') };
}

/** A VAPID key pair in the formats the Worker expects. */
export async function makeVapid() {
  const kp = (await crypto.webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = await crypto.webcrypto.subtle.exportKey('jwk', kp.privateKey);
  const raw = await crypto.webcrypto.subtle.exportKey('raw', kp.publicKey);
  return { publicKey: Buffer.from(raw).toString('base64url'), privateJwk: JSON.stringify(jwk), cryptoPublic: kp.publicKey };
}
