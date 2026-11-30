// Alerts we derive from the forecast itself. These matter even in the US: many NWS offices stop
// issuing Freeze Warnings once the growing season ends, so a hard freeze can arrive with no
// official alert. Outside the US they fill in the categories the forecast can see.
import type { Alert, Weather } from './types';
import { cToF, formatLocalDay, formatLocalTime, localParts } from './util';

const fmtT = (c: number, unit: 'F' | 'C') => (unit === 'F' ? `${Math.round(cToF(c))}°F` : `${Math.round(c)}°C`);
const HARD_FREEZE_C = -3.9; // 25°F — pipes at risk

/** First freezing period in the next ~36 h, if any. */
export function findFreeze(w: Weather, thresholdC: number, now = Date.now()) {
  const hrs = w.hourly.filter((h) => h.t >= now - 3600_000 && h.t <= now + 36 * 3600_000);
  const i0 = hrs.findIndex((h) => h.tempC <= thresholdC + 1e-9);
  if (i0 < 0) return null;
  let i = i0;
  let low = hrs[i0];
  while (i < hrs.length && hrs[i].tempC <= thresholdC + 0.25) {
    if (hrs[i].tempC < low.tempC) low = hrs[i];
    i++;
  }
  const start = hrs[i0].t;
  const lp = localParts(start, w.tz);
  // A freeze that starts after midnight belongs to the previous evening's "night".
  const nightDate = lp.hour < 12 ? localParts(start - 12 * 3600_000, w.tz).date : lp.date;
  return { start, low, hours: i - i0, nightDate };
}

function nightLabel(fz: { start: number; nightDate: string }, tz: string, now: number) {
  const today = localParts(now, tz).date;
  const tomorrow = localParts(now + 86400000, tz).date;
  if (fz.nightDate < today) return 'this morning';
  if (fz.nightDate === today) return 'tonight';
  if (fz.nightDate === tomorrow) return 'tomorrow night';
  return `${formatLocalDay(fz.start, tz, now)} night`;
}

export function deriveFreeze(w: Weather, opts: { thresholdC: number; unit: 'F' | 'C'; key: string }, now = Date.now()): Alert[] {
  const fz = findFreeze(w, opts.thresholdC, now);
  if (!fz) return [];
  const when = nightLabel(fz, w.tz, now);
  const lowT = fmtT(fz.low.tempC, opts.unit);
  const at = formatLocalTime(fz.low.t, w.tz);
  const hard = fz.low.tempC <= HARD_FREEZE_C;
  const dur = fz.hours >= 2 ? ` Below ${fmtT(opts.thresholdC, opts.unit)} for about ${fz.hours} hrs.` : '';
  const tip = hard
    ? 'Protect pipes (drip faucets, open sink cabinets), bring pets inside, cover plants.'
    : 'Cover tender plants, bring pets in, and check outdoor faucets.';
  const alerts: Alert[] = [
    {
      id: `fz:${opts.key}:${fz.nightDate}:${Math.round(opts.thresholdC * 10)}`,
      event: hard ? `Hard freeze ${when}` : `Freeze ${when}`,
      category: 'freeze',
      severity: hard ? 'severe' : 'moderate',
      warning: false,
      headline: `${hard ? 'Hard freeze' : 'Freeze'} expected ${when} — low near ${lowT}`,
      summary: `Low near ${lowT} around ${at}.${dur} ${tip}`,
      onset: fz.start,
      source: 'forecast',
      data: { lowC: fz.low.tempC, hours: fz.hours },
    },
  ];
  // Escalate once more if a freeze already announced turns into a hard freeze.
  if (hard) alerts[0].id = `hfz:${opts.key}:${fz.nightDate}`;
  return alerts;
}

/** Forecast hazards for places without an official alert feed (e.g. Mexico). */
export function deriveHazards(w: Weather, opts: { unit: 'F' | 'C'; key: string }, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  const nowLocal = localParts(now, w.tz);
  for (const d of w.daily.slice(0, 2)) {
    if (d.date < nowLocal.date) continue;
    if (d.date === nowLocal.date && nowLocal.hour >= 18) continue;
    const day = formatLocalDay(d.t + 12 * 3600_000, w.tz, now);
    const base = { source: 'forecast' as const, onset: d.t, ends: d.t + 86400000 };
    const feels = d.feelsMaxC ?? d.maxC;
    if (feels >= 40 || d.maxC >= 39) {
      out.push({ ...base, id: `heat:${opts.key}:${d.date}`, event: `Extreme heat ${day}`, category: 'heat', severity: feels >= 45 ? 'extreme' : 'severe', warning: false,
        headline: `Dangerous heat ${day}`, summary: `High near ${fmtT(d.maxC, opts.unit)}, feeling like ${fmtT(feels, opts.unit)}. Stay hydrated, find shade, check on neighbors and pets.` });
    }
    if (d.precipMm >= 50) {
      const amt = opts.unit === 'F' ? `${(d.precipMm / 25.4).toFixed(1)} in` : `${Math.round(d.precipMm)} mm`;
      out.push({ ...base, id: `rain:${opts.key}:${d.date}`, event: `Heavy rain ${day}`, category: 'flood', severity: d.precipMm >= 80 ? 'severe' : 'moderate', warning: false,
        headline: `Heavy rain ${day}`, summary: `Around ${amt} of rain expected. Watch for flooded streets — never drive through water.` });
    }
    if ((d.gustKph ?? 0) >= 75) {
      const g = opts.unit === 'F' ? `${Math.round(d.gustKph! * 0.621)} mph` : `${Math.round(d.gustKph!)} km/h`;
      out.push({ ...base, id: `wind:${opts.key}:${d.date}`, event: `Damaging wind ${day}`, category: 'wind', severity: 'moderate', warning: false,
        headline: `Strong wind gusts ${day}`, summary: `Gusts up to ${g}. Secure outdoor items and watch for falling branches.` });
    }
    if (d.code === 96 || d.code === 99) {
      out.push({ ...base, id: `storm:${opts.key}:${d.date}`, event: `Severe storms ${day}`, category: 'severe', severity: 'severe', warning: false,
        headline: `Strong thunderstorms with hail ${day}`, summary: `Thunderstorms with possible hail. Stay indoors during storms and keep your phone charged.` });
    }
    if ([71, 73, 75, 77, 85, 86].includes(d.code)) {
      out.push({ ...base, id: `snow:${opts.key}:${d.date}`, event: `Snow ${day}`, category: 'winter', severity: 'moderate', warning: false,
        headline: `Snow expected ${day}`, summary: `Snow in the forecast with a low near ${fmtT(d.minC, opts.unit)}. Roads may be slick.` });
    }
  }
  return out;
}
