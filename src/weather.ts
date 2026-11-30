// Picks the best provider for a place and returns one normalized shape.
//   US:        Open-Meteo base (HRRR/NBM) + official NWS forecast, live station obs, NWS alerts
//   Elsewhere: Open-Meteo forecast + NOAA NHC tropical storms + forecast-derived hazards
// Everything downstream (UI, notifications) is provider-agnostic.
import { deriveFreeze, deriveHazards } from './alerts';
import { applyNwsForecast, nwsAlerts, nwsPoint } from './providers/nws';
import { nhcStorms, tropicalAlerts } from './providers/nhc';
import { openMeteoForecast } from './providers/openmeteo';
import type { Alert, Env, Place, Weather } from './types';
import { cached, locKey } from './util';

const US_CODES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP']);

/** Decide whether NWS covers a place. Uses NWS itself as the source of truth. */
export async function resolvePlace(env: Env, place: Place): Promise<Place> {
  try {
    const pt = await nwsPoint(env, place.lat, place.lon);
    return { ...place, us: pt.us, tz: pt.tz ?? place.tz, cc: place.cc ?? (pt.us ? 'US' : place.cc) };
  } catch {
    // NWS hiccup: fall back to the country code we got from geocoding.
    return { ...place, us: place.us ?? (place.cc ? US_CODES.has(place.cc.toUpperCase()) : false) };
  }
}

export async function getWeather(env: Env, place: Place): Promise<Weather> {
  const p = place.us === undefined ? await resolvePlace(env, place) : place;
  return cached(env, `wx:${locKey(p.lat, p.lon)}`, 300, async () => {
    const w = await openMeteoForecast(p.lat, p.lon);
    if (p.us) {
      try {
        const pt = await nwsPoint(env, p.lat, p.lon);
        if (pt.us) await applyNwsForecast(env, w, pt);
      } catch {
        /* NWS down — Open-Meteo already uses NOAA models for the US */
      }
    }
    return w;
  });
}

export async function officialAlerts(env: Env, place: Place): Promise<Alert[]> {
  if (place.us) return nwsAlerts(env, place.lat, place.lon);
  const storms = await nhcStorms(env).catch(() => []);
  return tropicalAlerts(storms, place.lat, place.lon, place.name);
}

export function forecastAlerts(w: Weather, place: Place, opts: { thresholdC: number; unit: 'F' | 'C' }): Alert[] {
  const key = locKey(place.lat, place.lon);
  const out = deriveFreeze(w, { ...opts, key });
  if (!place.us) out.push(...deriveHazards(w, { unit: opts.unit, key }));
  return out;
}
