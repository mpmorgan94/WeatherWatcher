// NOAA National Hurricane Center: active Atlantic + East Pacific storms (covers Mexico's coasts).
import type { Alert, Env } from '../types';
import { cached, fetchJson, haversineKm, userAgent } from '../util';

interface Storm {
  id: string;
  name: string;
  classification: string; // TD, TS, HU, STD, STS, PTC, PC
  intensity: string; // knots
  latitudeNumeric: number;
  longitudeNumeric: number;
  movementDir?: number;
  movementSpeed?: number;
}

const CLASS_NAME: Record<string, string> = {
  HU: 'Hurricane', TS: 'Tropical Storm', TD: 'Tropical Depression', STS: 'Subtropical Storm',
  STD: 'Subtropical Depression', PTC: 'Potential Tropical Cyclone', PC: 'Post-Tropical Cyclone',
};

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export async function nhcStorms(env: Env): Promise<Storm[]> {
  return cached(env, 'nhc:storms', 600, async () => {
    const d = await fetchJson<any>('https://www.nhc.noaa.gov/CurrentStorms.json', { headers: { 'User-Agent': userAgent(env) } });
    return (d.activeStorms ?? []) as Storm[];
  });
}

export function tropicalAlerts(storms: Storm[], lat: number, lon: number, place = 'your area'): Alert[] {
  const out: Alert[] = [];
  for (const s of storms) {
    const km = haversineKm(lat, lon, s.latitudeNumeric, s.longitudeNumeric);
    const cls = s.classification;
    const radius = cls === 'HU' ? 650 : 450;
    if (km > radius || cls === 'PC') continue;
    const kind = CLASS_NAME[cls] ?? 'Tropical system';
    const mph = Math.round(Number(s.intensity) * 1.15078);
    const dir = s.movementDir != null ? DIRS[Math.round(s.movementDir / 45) % 8] : null;
    const name = `${kind} ${s.name}`.trim();
    out.push({
      id: `nhc:${s.id}:${cls}`,
      event: name,
      category: 'tropical',
      severity: cls === 'HU' ? 'extreme' : cls === 'TS' || cls === 'STS' ? 'severe' : 'moderate',
      warning: cls === 'HU' || ((cls === 'TS' || cls === 'STS') && km < 300),
      headline: `${name} is about ${Math.round(km)} km from ${place}`,
      summary: `${name} is ~${Math.round(km)} km (${Math.round(km * 0.621)} mi) away with winds near ${mph} mph${dir ? `, moving ${dir}` : ''}. Follow local civil protection guidance.`,
      source: 'official',
      data: { km, mph },
    });
  }
  return out;
}
