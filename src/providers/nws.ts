// US National Weather Service (api.weather.gov): official alerts, the forecaster-edited
// forecast, and live station observations. Public domain, no key, User-Agent required.
import type { Alert, Category, Env, Severity, Weather } from '../types';
import { cached, fToC, fetchJson, locKey, userAgent } from '../util';

const BASE = 'https://api.weather.gov';

export interface NwsPoint {
  us: boolean;
  grid?: string; // "EWX/156,91"
  tz?: string;
  city?: string;
  state?: string;
  stations?: string;
}

const headers = (env: Env) => ({ 'User-Agent': userAgent(env), Accept: 'application/geo+json' });

/** Resolve a point; `us:false` when NWS doesn't cover it (e.g. Mexico). Cached for 30 days. */
export async function nwsPoint(env: Env, lat: number, lon: number): Promise<NwsPoint> {
  return cached(env, `pt:${locKey(lat, lon)}`, 30 * 86400, async () => {
    try {
      const d = await fetchJson<any>(`${BASE}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: headers(env) });
      const p = d.properties;
      return {
        us: true,
        grid: `${p.gridId}/${p.gridX},${p.gridY}`,
        tz: p.timeZone,
        city: p.relativeLocation?.properties?.city,
        state: p.relativeLocation?.properties?.state,
        stations: p.observationStations,
      };
    } catch (e: any) {
      if (e?.status === 404) return { us: false };
      throw e; // transient — don't cache
    }
  });
}

// NWS icon slug -> WMO weather code, so every provider speaks the same language.
const ICON_TO_WMO: Record<string, number> = {
  skc: 0, few: 1, sct: 2, bkn: 2, ovc: 3,
  wind_skc: 0, wind_few: 1, wind_sct: 2, wind_bkn: 2, wind_ovc: 3,
  snow: 73, rain_snow: 73, rain_sleet: 66, snow_sleet: 77, fzra: 67, rain_fzra: 66, snow_fzra: 67, sleet: 66,
  rain: 63, rain_showers: 80, rain_showers_hi: 80, tsra: 95, tsra_sct: 95, tsra_hi: 95,
  tornado: 99, hurricane: 99, tropical_storm: 95, dust: 45, smoke: 45, haze: 45, hot: 0, cold: 0, blizzard: 75, fog: 45,
};

export function nwsIconToWmo(icon?: string | null): number | undefined {
  if (!icon) return undefined;
  const m = icon.match(/\/(?:day|night)\/([a-z_]+)/);
  return m ? ICON_TO_WMO[m[1]] : undefined;
}

const nextDate = (date: string) => new Date(Date.parse(date + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

/** Overlay the official NWS forecast + latest observation onto the base forecast (in place). */
export async function applyNwsForecast(env: Env, w: Weather, pt: NwsPoint): Promise<void> {
  if (!pt.grid) return;
  const h = headers(env);
  const [hourlyR, dailyR, obsR] = await Promise.allSettled([
    fetchJson<any>(`${BASE}/gridpoints/${pt.grid}/forecast/hourly`, { headers: h }),
    fetchJson<any>(`${BASE}/gridpoints/${pt.grid}/forecast`, { headers: h }),
    latestObservation(env, pt),
  ]);

  if (hourlyR.status === 'fulfilled') {
    const byT = new Map(w.hourly.map((x) => [x.t, x]));
    for (const p of hourlyR.value.properties?.periods ?? []) {
      const hp = byT.get(Date.parse(p.startTime));
      if (!hp || typeof p.temperature !== 'number') continue;
      hp.tempC = p.temperatureUnit === 'C' ? p.temperature : fToC(p.temperature);
      if (p.probabilityOfPrecipitation?.value != null) hp.pop = p.probabilityOfPrecipitation.value;
      const code = nwsIconToWmo(p.icon);
      if (code !== undefined) hp.code = code;
    }
  }

  if (dailyR.status === 'fulfilled') {
    const byDate = new Map(w.daily.map((x) => [x.date, x]));
    for (const p of dailyR.value.properties?.periods ?? []) {
      if (typeof p.temperature !== 'number') continue;
      const tC = p.temperatureUnit === 'C' ? p.temperature : fToC(p.temperature);
      const date = String(p.startTime).slice(0, 10);
      const pop = p.probabilityOfPrecipitation?.value;
      if (p.isDaytime) {
        const d = byDate.get(date);
        if (!d) continue;
        d.maxC = tC;
        const code = nwsIconToWmo(p.icon);
        if (code !== undefined) d.code = code;
        if (pop != null) d.pop = Math.max(pop, 0);
        d.text = p.shortForecast;
      } else {
        // An overnight low starting the evening of D is the morning low of D+1.
        const d = byDate.get(nextDate(date));
        if (d) d.minC = tC;
      }
    }
  }

  if (obsR.status === 'fulfilled' && obsR.value) {
    const o = obsR.value;
    const age = Date.now() - Date.parse(o.timestamp);
    if (age < 90 * 60_000 && o.temperature?.value != null) {
      const c = w.current;
      const modelDelta = c.feelsC - c.tempC; // keep the model's wind/humidity adjustment
      c.tempC = o.temperature.value;
      if (o.relativeHumidity?.value != null) c.humidity = Math.round(o.relativeHumidity.value);
      if (o.dewpoint?.value != null) c.dewC = o.dewpoint.value;
      c.feelsC = o.windChill?.value ?? o.heatIndex?.value ?? c.tempC + modelDelta;
      const code = nwsIconToWmo(o.icon);
      if (code !== undefined) c.code = code;
      if (o.textDescription) c.label = o.textDescription;
      c.t = Date.parse(o.timestamp);
    }
  }
}

async function latestObservation(env: Env, pt: NwsPoint): Promise<any | null> {
  if (!pt.stations) return null;
  const stations = await cached(env, `st2:${pt.grid}`, 7 * 86400, async () => {
    const d = await fetchJson<any>(pt.stations!, { headers: headers(env) });
    return ((d.features ?? []) as any[]).slice(0, 3).map((f) => f.properties?.stationIdentifier as string).filter(Boolean);
  });
  // Nearest stations sometimes lag for hours; take the freshest valid reading of the closest three.
  const obs = await Promise.allSettled(
    stations.map((s) => fetchJson<any>(`${BASE}/stations/${s}/observations/latest`, { headers: headers(env) }, 6000)),
  );
  let best: any = null;
  for (const r of obs) {
    const p = r.status === 'fulfilled' ? r.value.properties : null;
    if (!p || p.temperature?.value == null) continue;
    if (!best || Date.parse(p.timestamp) > Date.parse(best.timestamp)) best = p;
  }
  return best;
}

// ---- Alerts -------------------------------------------------------------

export function categorize(event: string): Category {
  const e = event.toLowerCase();
  if (/hurricane|tropical|storm surge|typhoon/.test(e)) return 'tropical';
  if (/freeze|frost|wind chill|extreme cold|cold weather/.test(e)) return 'freeze';
  if (/winter|snow|ice storm|blizzard|sleet|freezing rain|freezing fog|lake effect|avalanche/.test(e)) return 'winter';
  if (/heat/.test(e)) return 'heat';
  if (/flood|hydrologic/.test(e)) return 'flood';
  if (/tornado|thunderstorm|severe weather|extreme wind/.test(e)) return 'severe';
  if (/wind|fire|red flag|dust|fog|smoke|air quality|air stagnation/.test(e)) return 'wind';
  return 'other';
}

const MARINE = /small craft|gale|marine|hazardous seas|freezing spray|^storm (warning|watch)$|hurricane force wind|low water|brisk wind|rip current|beach hazard|high surf|lakeshore/i;

function clean(s?: string | null) {
  return (s ?? '').replace(/\s+/g, ' ').replace(/\.\.\./g, ' — ').trim();
}

function summarize(p: any): string {
  const desc: string = p.description ?? '';
  const what = desc.match(/\*\s*WHAT\.\.\.([\s\S]*?)(?=\n\s*\n|\n\*|$)/);
  const when = desc.match(/\*\s*WHEN\.\.\.([\s\S]*?)(?=\n\s*\n|\n\*|$)/);
  let s = '';
  if (what) s = clean(what[1]);
  if (when) s += (s ? ' ' : '') + clean(when[1]);
  if (!s) s = clean(p.parameters?.NWSheadline?.[0]) || clean(p.headline);
  return s.length > 240 ? s.slice(0, 237).trimEnd() + '…' : s;
}

export async function nwsAlerts(env: Env, lat: number, lon: number): Promise<Alert[]> {
  const d = await fetchJson<any>(`${BASE}/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}&status=actual`, { headers: headers(env) }, 7000);
  const out: Alert[] = [];
  for (const f of d.features ?? []) {
    const p = f.properties;
    if (!p || p.messageType === 'Cancel' || p.status !== 'Actual') continue;
    const expires = Date.parse(p.ends || p.expires);
    if (expires && expires < Date.now()) continue;
    const event: string = p.event ?? 'Weather Alert';
    if (MARINE.test(event)) continue;
    const sev = String(p.severity || 'Minor').toLowerCase();
    const severity: Severity = (['extreme', 'severe', 'moderate', 'minor'].includes(sev) ? sev : 'minor') as Severity;
    out.push({
      id: `nws:${p.id}`,
      refs: (p.references ?? []).map((r: any) => `nws:${r.identifier}`),
      update: p.messageType !== 'Alert',
      event,
      category: categorize(event),
      severity,
      warning: /warning|emergency/i.test(event) || severity === 'extreme',
      headline: clean(p.headline) || event,
      summary: summarize(p),
      description: p.description ?? undefined,
      instruction: p.instruction ?? undefined,
      onset: Date.parse(p.onset || p.effective) || undefined,
      ends: expires || undefined,
      source: 'official',
    });
  }
  const rank = { extreme: 0, severe: 1, moderate: 2, minor: 3 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
