import { nwsPoint } from './providers/nws';
import type { Env } from './types';
import { cached, fetchJson, locKey, userAgent } from './util';

export interface GeoResult {
  name: string;
  region?: string;
  country?: string;
  cc?: string;
  lat: number;
  lon: number;
  tz?: string;
}

/** Forward search via Open-Meteo's GeoNames-based geocoder (free, keyless). */
export async function searchPlaces(env: Env, q: string): Promise<GeoResult[]> {
  const query = q.trim().slice(0, 80);
  if (query.length < 2) return [];
  return cached(env, `geo:${query.toLowerCase()}`, 7 * 86400, async () => {
    const d = await fetchJson<any>(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=en&format=json`);
    return (d.results ?? []).map((r: any) => ({
      name: r.name,
      region: r.admin1,
      country: r.country,
      cc: r.country_code,
      lat: r.latitude,
      lon: r.longitude,
      tz: r.timezone,
    }));
  });
}

/** Reverse lookup: NWS for US points (no third-party call), OpenStreetMap Nominatim elsewhere. */
export async function reversePlace(env: Env, lat: number, lon: number): Promise<GeoResult> {
  return cached(env, `rev:${locKey(lat, lon)}`, 30 * 86400, async () => {
    try {
      const pt = await nwsPoint(env, lat, lon);
      if (pt.us && pt.city) return { name: pt.city, region: pt.state, country: 'United States', cc: 'US', lat, lon, tz: pt.tz };
    } catch {
      /* fall through */
    }
    const d = await fetchJson<any>(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=jsonv2&zoom=10&accept-language=en`,
      { headers: { 'User-Agent': userAgent(env) } },
    );
    const a = d.address ?? {};
    return {
      name: a.city || a.town || a.village || a.municipality || a.county || a.state || d.name || 'Dropped pin',
      region: a.state,
      country: a.country,
      cc: a.country_code ? String(a.country_code).toUpperCase() : undefined,
      lat,
      lon,
    };
  });
}
