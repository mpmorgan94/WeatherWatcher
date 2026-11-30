import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveFreeze, deriveHazards, findFreeze } from '../../src/alerts';
import { tropicalAlerts } from '../../src/providers/nhc';
import { AUSTIN, EVENING, HOUR, LATE_MORNING, MONTERREY, PRE_DAWN, diurnal, normalizedWeather } from '../helpers/fixtures';

const F = (f: number) => ((f - 32) * 5) / 9;
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('findFreeze', () => {
  it('finds nothing when every hour stays above the line', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(3, 15) }) as any;
    expect(findFreeze(w, 0, EVENING)).toBeNull();
  });

  it('finds the first freezing hour, the low, its hour, and how long it lasts', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(-3, 10) }) as any;
    const fz = findFreeze(w, 0, EVENING)!;
    expect(fz).not.toBeNull();
    const hrs = w.hourly.filter((h: any) => h.t >= EVENING - HOUR && h.t <= EVENING + 36 * HOUR);
    const first = hrs.find((h: any) => h.tempC <= 0);
    expect(fz.start).toBe(first.t);
    expect(fz.low.tempC).toBe(-3);
    expect(fz.hours).toBeGreaterThan(2);
    // A window of consecutive hours, all at/below the line (± tolerance)
    const window = hrs.filter((h: any) => h.t >= fz.start).slice(0, fz.hours);
    expect(window.every((h: any) => h.tempC <= 0.25)).toBe(true);
  });

  it('assigns a freeze that begins after midnight to the previous evening ("night of")', () => {
    vi.setSystemTime(EVENING);
    // Only 3–5 AM local Tuesday are below freezing.
    const w = normalizedWeather({ now: EVENING, tempAt: (t) => { const h = new Date(t - 6 * HOUR).getUTCHours(); return h >= 3 && h <= 5 && t > EVENING ? -1 : 6; } }) as any;
    const fz = findFreeze(w, 0, EVENING)!;
    expect(new Date(fz.start - 6 * HOUR).getUTCHours()).toBe(3);
    expect(fz.nightDate).toBe('2026-11-30'); // Monday night, not Tuesday
  });

  it('respects the 36-hour look-ahead window', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: (t) => (t > EVENING + 40 * HOUR ? -5 : 8) }) as any;
    expect(findFreeze(w, 0, EVENING)).toBeNull();
  });
});

describe('deriveFreeze (forecast heads-up)', () => {
  it('words a regular freeze with the low in the user’s unit', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(F(29), F(50)) }) as any;
    const [a] = deriveFreeze(w, { thresholdC: 0, unit: 'F', key: '30.27,-97.74' }, EVENING);
    expect(a).toMatchObject({ category: 'freeze', source: 'forecast', warning: false, severity: 'moderate' });
    expect(a.event).toBe('Freeze tonight');
    expect(a.summary).toMatch(/^Low near 29°F around \d{1,2} (AM|PM)\./);
    expect(a.id).toBe('fz:30.27,-97.74:2026-11-30:0');
    const [c] = deriveFreeze(w, { thresholdC: 0, unit: 'C', key: 'k' }, EVENING);
    expect(c.summary).toMatch(/^Low near -2°C/);
  });

  it('escalates to a hard freeze at or below 25°F with its own id', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(F(22), F(40)) }) as any;
    const [a] = deriveFreeze(w, { thresholdC: 0, unit: 'F', key: 'k' }, EVENING);
    expect(a.event).toBe('Hard freeze tonight');
    expect(a.severity).toBe('severe');
    expect(a.id).toBe('hfz:k:2026-11-30');
    expect(a.summary).toMatch(/pipes/i);
  });

  it('includes the freeze line in the id so changing the line can alert again', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(F(33), F(50)) }) as any;
    expect(deriveFreeze(w, { thresholdC: 0, unit: 'F', key: 'k' }, EVENING)).toHaveLength(0);
    const [a] = deriveFreeze(w, { thresholdC: F(36), unit: 'F', key: 'k' }, EVENING);
    expect(a.id).toBe(`fz:k:2026-11-30:${Math.round(F(36) * 10)}`);
    expect(a.summary).toMatch(/Below 36°F/);
  });

  it('says "tomorrow night" for a freeze the following night', () => {
    vi.setSystemTime(LATE_MORNING);
    // Warm tonight, freezing the night after.
    const w = normalizedWeather({ now: LATE_MORNING, tempAt: (t) => (t > LATE_MORNING + 30 * HOUR && t < LATE_MORNING + 36 * HOUR ? -1 : 9) }) as any;
    const [a] = deriveFreeze(w, { thresholdC: 0, unit: 'F', key: 'k' }, LATE_MORNING);
    expect(a.event).toBe('Freeze tomorrow night');
  });

  it('says "this morning" for a freeze already underway before dawn', () => {
    vi.setSystemTime(PRE_DAWN);
    const w = normalizedWeather({ now: PRE_DAWN, tempAt: (t) => (t < PRE_DAWN + 4 * HOUR ? -1 : 10) }) as any;
    const [a] = deriveFreeze(w, { thresholdC: 0, unit: 'F', key: 'k' }, PRE_DAWN);
    expect(a.event).toBe('Freeze this morning'); // already underway at 3 AM
  });
});

describe('deriveHazards (non-US)', () => {
  const at = (now: number, over: (d: any, i: number) => void) => {
    vi.setSystemTime(now);
    const w = normalizedWeather({ now, place: MONTERREY, tempAt: diurnal(15, 28, MONTERREY.offsetSec) }) as any;
    w.daily.forEach(over);
    return deriveHazards(w, { unit: 'C', key: 'mx' }, now);
  };

  it('stays quiet on an ordinary day', () => {
    expect(at(LATE_MORNING, () => {})).toEqual([]);
  });
  it.each([
    ['heat at feels ≥ 40 °C', (d: any) => { d.feelsMaxC = 40; }, 'heat'],
    ['heat at max ≥ 39 °C', (d: any) => { d.maxC = 39; }, 'heat'],
    ['heavy rain ≥ 50 mm', (d: any) => { d.precipMm = 50; }, 'flood'],
    ['damaging gusts ≥ 75 km/h', (d: any) => { d.gustKph = 75; }, 'wind'],
    ['hail storms (code 96)', (d: any) => { d.code = 96; }, 'severe'],
    ['snow (code 73)', (d: any) => { d.code = 73; }, 'winter'],
  ])('triggers %s', (_n, mut, cat) => {
    const out = at(LATE_MORNING, (d, i) => i === 1 && mut(d));
    expect(out).toHaveLength(1);
    expect(out[0].category).toBe(cat);
    expect(out[0].id).toMatch(/:mx:\d{4}-\d{2}-\d{2}$/);
  });
  it('does not trigger just under each threshold', () => {
    expect(at(LATE_MORNING, (d, i) => { if (i === 1) Object.assign(d, { feelsMaxC: 39.9, maxC: 38.9, precipMm: 49.9, gustKph: 74.9, code: 95 }); })).toEqual([]);
  });
  it('only looks at today and tomorrow', () => {
    expect(at(LATE_MORNING, (d, i) => { if (i === 3) d.precipMm = 120; })).toEqual([]);
  });
  it('drops today’s hazards after 6 PM local (too late to be useful)', () => {
    expect(at(EVENING, (d, i) => { if (i === 0) d.precipMm = 120; })).toEqual([]);
  });
  it('converts amounts for °F users', () => {
    vi.setSystemTime(LATE_MORNING);
    const w = normalizedWeather({ now: LATE_MORNING, place: MONTERREY }) as any;
    w.daily[1].precipMm = 63.5;
    w.daily[1].gustKph = 80.5;
    const out = deriveHazards(w, { unit: 'F', key: 'mx' }, LATE_MORNING);
    expect(out.find((a) => a.category === 'flood')!.summary).toMatch(/2\.5 in/);
    expect(out.find((a) => a.category === 'wind')!.summary).toMatch(/50 mph/);
  });
});

describe('tropicalAlerts (NHC)', () => {
  const storm = (o: any) => ({ id: 'ep152026', name: 'Lidia', classification: 'HU', intensity: '85', latitudeNumeric: 22, longitudeNumeric: -106, movementDir: 45, movementSpeed: 10, ...o });
  it('alerts for a hurricane within 650 km, with distance and wind in mph', () => {
    const [a] = tropicalAlerts([storm({})], 20.67, -103.35, 'Guadalajara'); // ~380 km
    expect(a).toMatchObject({ category: 'tropical', severity: 'extreme', warning: true, id: 'nhc:ep152026:HU' });
    expect(a.summary).toMatch(/winds near 98 mph, moving NE/);
    expect(a.data!.km).toBeGreaterThan(300);
    expect(a.data!.km).toBeLessThan(450);
  });
  it('ignores distant storms and post-tropical systems', () => {
    expect(tropicalAlerts([storm({ latitudeNumeric: 30, longitudeNumeric: -125 })], 20.67, -103.35)).toEqual([]);
    expect(tropicalAlerts([storm({ classification: 'PC', latitudeNumeric: 20.7, longitudeNumeric: -103.4 })], 20.67, -103.35)).toEqual([]);
  });
  it('uses a tighter 450 km radius for tropical storms, and only warns within 300 km', () => {
    expect(tropicalAlerts([storm({ classification: 'TS' })], 20.67, -103.35)[0]).toMatchObject({ severity: 'severe', warning: false });
    expect(tropicalAlerts([storm({ classification: 'TS', latitudeNumeric: 21, longitudeNumeric: -104 })], 20.67, -103.35)[0].warning).toBe(true);
    expect(tropicalAlerts([storm({ classification: 'TS', latitudeNumeric: 24.5, longitudeNumeric: -107 })], 20.67, -103.35)).toEqual([]);
  });
  it('changes id when a storm is upgraded so the upgrade alerts again', () => {
    const ts = tropicalAlerts([storm({ classification: 'TS' })], 20.67, -103.35)[0].id;
    const hu = tropicalAlerts([storm({ classification: 'HU' })], 20.67, -103.35)[0].id;
    expect(ts).not.toBe(hu);
  });
  it('is not used for the US place in the fixture (sanity: far from Austin)', () => {
    expect(tropicalAlerts([storm({})], AUSTIN.lat, AUSTIN.lon)).toEqual([]);
  });
});
