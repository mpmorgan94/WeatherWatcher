import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyNwsForecast, categorize, nwsAlerts, nwsIconToWmo, nwsPoint } from '../../src/providers/nws';
import { makeD1 } from '../helpers/d1';
import { AUSTIN, EVENING, HOUR, normalizedWeather, nwsFeature } from '../helpers/fixtures';
import { json, mockFetch } from '../helpers/net';

const iso = (t: number) => new Date(t - 6 * HOUR).toISOString().replace('.000Z', '-06:00');
let env: any;
beforeEach(() => { env = { DB: makeD1() }; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(EVENING); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('categorize (event name → category)', () => {
  it.each([
    ['Freeze Warning', 'freeze'], ['Hard Freeze Warning', 'freeze'], ['Frost Advisory', 'freeze'], ['Freeze Watch', 'freeze'],
    ['Wind Chill Warning', 'freeze'], ['Extreme Cold Warning', 'freeze'], ['Cold Weather Advisory', 'freeze'],
    ['Winter Storm Warning', 'winter'], ['Ice Storm Warning', 'winter'], ['Blizzard Warning', 'winter'], ['Winter Weather Advisory', 'winter'], ['Snow Squall Warning', 'winter'],
    ['Tornado Warning', 'severe'], ['Tornado Watch', 'severe'], ['Severe Thunderstorm Warning', 'severe'], ['Extreme Wind Warning', 'severe'],
    ['Flash Flood Warning', 'flood'], ['Flood Watch', 'flood'], ['Coastal Flood Advisory', 'flood'], ['Hydrologic Outlook', 'flood'],
    ['Heat Advisory', 'heat'], ['Extreme Heat Warning', 'heat'], ['Excessive Heat Watch', 'heat'],
    ['High Wind Warning', 'wind'], ['Wind Advisory', 'wind'], ['Red Flag Warning', 'wind'], ['Dense Fog Advisory', 'wind'], ['Air Quality Alert', 'wind'],
    ['Hurricane Warning', 'tropical'], ['Tropical Storm Watch', 'tropical'], ['Storm Surge Warning', 'tropical'],
    ['Tsunami Warning', 'other'], ['Civil Emergency Message', 'other'], ['Special Weather Statement', 'other'],
  ])('%s → %s', (event, cat) => expect(categorize(event)).toBe(cat));
});

describe('nwsIconToWmo', () => {
  it.each([
    ['https://api.weather.gov/icons/land/day/skc?size=small', 0],
    ['https://api.weather.gov/icons/land/night/few?size=small', 1],
    ['https://api.weather.gov/icons/land/day/bkn?size=small', 2],
    ['https://api.weather.gov/icons/land/night/ovc?size=small', 3],
    ['https://api.weather.gov/icons/land/day/rain_showers,40?size=small', 80],
    ['https://api.weather.gov/icons/land/day/tsra,60/tsra,80?size=medium', 95],
    ['https://api.weather.gov/icons/land/night/snow,50?size=small', 73],
    ['https://api.weather.gov/icons/land/day/fzra?size=small', 67],
    ['https://api.weather.gov/icons/land/day/fog?size=small', 45],
  ])('%s → %i', (icon, code) => expect(nwsIconToWmo(icon)).toBe(code));
  it('returns undefined for missing or unknown icons', () => {
    expect(nwsIconToWmo(null)).toBeUndefined();
    expect(nwsIconToWmo('https://api.weather.gov/icons/land/day/mystery')).toBeUndefined();
  });
});

describe('nwsPoint (coverage check)', () => {
  it('marks a covered point as US with grid, tz and city, and caches it', async () => {
    const calls = mockFetch([['/points/', () => json({ properties: { gridId: 'EWX', gridX: 156, gridY: 91, timeZone: 'America/Chicago', observationStations: 'https://api.weather.gov/gridpoints/EWX/156,91/stations', relativeLocation: { properties: { city: 'Austin', state: 'TX' } } } })]]);
    const p = await nwsPoint(env, AUSTIN.lat, AUSTIN.lon);
    expect(p).toEqual({ us: true, grid: 'EWX/156,91', tz: 'America/Chicago', city: 'Austin', state: 'TX', stations: 'https://api.weather.gov/gridpoints/EWX/156,91/stations' });
    await nwsPoint(env, AUSTIN.lat, AUSTIN.lon);
    expect(calls).toHaveLength(1);
    expect(calls[0].url.pathname).toBe('/points/30.2672,-97.7431');
    expect((calls[0].init!.headers as any)['User-Agent']).toMatch(/^WeatherWatcher-PWA\/1\.0/);
  });
  it('treats 404 as "not covered" (e.g. Mexico) and caches that', async () => {
    const calls = mockFetch([['/points/', () => json({ title: 'Not found' }, 404)]]);
    expect(await nwsPoint(env, 25.6866, -100.3161)).toEqual({ us: false });
    await nwsPoint(env, 25.6866, -100.3161);
    expect(calls).toHaveLength(1);
  });
  it('throws on outages and does not cache the failure', async () => {
    const calls = mockFetch([['/points/', () => json({}, 503)]]);
    await expect(nwsPoint(env, 30, -97)).rejects.toThrow();
    await expect(nwsPoint(env, 30, -97)).rejects.toThrow();
    expect(calls).toHaveLength(2);
  });
});

describe('nwsAlerts (filter + normalize)', () => {
  const features = [
    nwsFeature({ id: 'fw1', event: 'Freeze Warning', severity: 'Moderate' }),
    nwsFeature({ id: 'tor', event: 'Tornado Warning', severity: 'Extreme', description: 'The National Weather Service has issued a tornado warning.', parameters: { NWSheadline: ['TORNADO WARNING IN EFFECT UNTIL 515 PM CST'] } }),
    nwsFeature({ id: 'can', event: 'Frost Advisory', messageType: 'Cancel' }),
    nwsFeature({ id: 'test', event: 'Freeze Warning', status: 'Test' }),
    nwsFeature({ id: 'old', event: 'Wind Advisory', ends: new Date(EVENING - HOUR).toISOString(), expires: new Date(EVENING - HOUR).toISOString() }),
    nwsFeature({ id: 'sca', event: 'Small Craft Advisory' }),
    nwsFeature({ id: 'rip', event: 'Rip Current Statement' }),
    nwsFeature({ id: 'upd', event: 'Freeze Warning', messageType: 'Update', references: [{ identifier: 'fw0' }] }),
    nwsFeature({ id: 'unk', event: 'Special Weather Statement', severity: 'Unknown', ends: null }),
  ];
  beforeEach(() => { mockFetch([['/alerts/active', () => json({ features })]]); });

  it('drops cancels, tests, expired and marine products', async () => {
    const ids = (await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon)).map((a) => a.id);
    expect(ids.sort()).toEqual(['nws:fw1', 'nws:tor', 'nws:unk', 'nws:upd'].sort());
  });
  it('sorts by severity, most serious first', async () => {
    const out = await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon);
    expect(out[0].id).toBe('nws:tor');
    expect(out[out.length - 1].severity).toBe('minor');
  });
  it('builds a short summary from WHAT + WHEN, falling back to the NWS headline', async () => {
    const out = await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon);
    const fw = out.find((a) => a.id === 'nws:fw1')!;
    expect(fw.summary).toBe('Sub-freezing temperatures as low as 25 expected. From 10 PM this evening to 9 AM CST Tuesday.');
    expect(fw.summary).not.toMatch(/IMPACTS/);
    expect(out.find((a) => a.id === 'nws:tor')!.summary).toBe('TORNADO WARNING IN EFFECT UNTIL 515 PM CST');
  });
  it('flags warnings (break through quiet hours) and maps severity', async () => {
    const out = await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon);
    const by = Object.fromEntries(out.map((a) => [a.id, a]));
    expect(by['nws:fw1']).toMatchObject({ warning: true, category: 'freeze', severity: 'moderate', source: 'official' });
    expect(by['nws:tor']).toMatchObject({ warning: true, category: 'severe', severity: 'extreme' });
    expect(by['nws:unk']).toMatchObject({ warning: false, severity: 'minor', category: 'other' });
  });
  it('marks updates and keeps their references for de-duplication', async () => {
    const upd = (await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon)).find((a) => a.id === 'nws:upd')!;
    expect(upd.update).toBe(true);
    expect(upd.refs).toEqual(['nws:fw0']);
  });
  it('parses onset/ends into epoch ms', async () => {
    const fw = (await nwsAlerts(env, AUSTIN.lat, AUSTIN.lon)).find((a) => a.id === 'nws:fw1')!;
    expect(fw.onset).toBe(EVENING);
    expect(fw.ends).toBe(EVENING + 13 * HOUR);
  });
});

describe('applyNwsForecast (US overlay)', () => {
  const pt = { us: true, grid: 'EWX/156,91', stations: 'https://api.weather.gov/gridpoints/EWX/156,91/stations' };
  const base = () => normalizedWeather({ now: EVENING }) as any;

  function nwsRoutes(o: { hourly?: any[]; daily?: any[]; obs?: Record<string, any>; failHourly?: boolean }) {
    return mockFetch([
      ['/forecast/hourly', () => (o.failHourly ? json({}, 500) : json({ properties: { periods: o.hourly ?? [] } }))],
      ['/forecast', () => json({ properties: { periods: o.daily ?? [] } })],
      ['/stations?', () => json({})],
      [/\/gridpoints\/EWX\/156,91\/stations$/, () => json({ features: ['KATT', 'KAUS', 'KEDC'].map((s) => ({ properties: { stationIdentifier: s } })) })],
      [/\/stations\/(\w+)\/observations\/latest/, (u) => json({ properties: o.obs?.[u.pathname.split('/')[2]] ?? null })],
    ]);
  }

  it('replaces hourly temperature (°F→°C), rain chance and sky for matching hours only', async () => {
    const w = base();
    const t = w.hourly[2].t;
    nwsRoutes({ hourly: [{ startTime: iso(t), temperature: 41, temperatureUnit: 'F', probabilityOfPrecipitation: { value: 30 }, icon: 'https://api.weather.gov/icons/land/night/rain_showers,30' }, { startTime: '2020-01-01T00:00:00-06:00', temperature: 99, temperatureUnit: 'F' }] });
    const before = w.hourly.map((h: any) => h.tempC);
    await applyNwsForecast(env, w, pt);
    expect(w.hourly[2].tempC).toBeCloseTo(5, 5);
    expect(w.hourly[2].pop).toBe(30);
    expect(w.hourly[2].code).toBe(80);
    expect(w.hourly.filter((h: any, i: number) => i !== 2).map((h: any) => h.tempC)).toEqual(before.filter((_: any, i: number) => i !== 2));
  });

  it('daytime periods set the high; a night period sets the NEXT morning’s low', async () => {
    const w = base();
    const d0 = w.daily[0], d1 = w.daily[1];
    nwsRoutes({ daily: [
      { startTime: `${d0.date}T06:00:00-06:00`, isDaytime: true, temperature: 63, temperatureUnit: 'F', shortForecast: 'Sunny', icon: 'https://api.weather.gov/icons/land/day/skc', probabilityOfPrecipitation: { value: 0 } },
      { startTime: `${d0.date}T18:00:00-06:00`, isDaytime: false, temperature: 41, temperatureUnit: 'F', shortForecast: 'Clear' },
    ] });
    await applyNwsForecast(env, w, pt);
    expect(w.daily[0].maxC).toBeCloseTo((63 - 32) * 5 / 9, 5);
    expect(w.daily[0].text).toBe('Sunny');
    expect(w.daily[1].minC).toBeCloseTo(5, 5);
    expect(w.daily[0].minC).toBe(d0.minC); // tonight's low does not overwrite this morning's
    expect(d1).toBeDefined();
  });

  it('uses the freshest valid observation of the three nearest stations', async () => {
    const w = base();
    nwsRoutes({ obs: {
      KATT: { timestamp: new Date(EVENING - 3 * HOUR).toISOString(), temperature: { value: 9 } },
      KAUS: { timestamp: new Date(EVENING - 20 * 60_000).toISOString(), temperature: { value: 11.1 }, relativeHumidity: { value: 47.4 }, dewpoint: { value: 0.3 }, windChill: { value: 9.5 }, textDescription: 'Clear', icon: 'https://api.weather.gov/icons/land/night/skc' },
      KEDC: { timestamp: new Date(EVENING - 10 * 60_000).toISOString(), temperature: { value: null } },
    } });
    await applyNwsForecast(env, w, pt);
    expect(w.current).toMatchObject({ tempC: 11.1, humidity: 47, dewC: 0.3, feelsC: 9.5, label: 'Clear', code: 0 });
  });

  it('ignores observations older than 90 minutes', async () => {
    const w = base();
    const model = w.current.tempC;
    nwsRoutes({ obs: { KATT: { timestamp: new Date(EVENING - 2 * HOUR).toISOString(), temperature: { value: -20 } } } });
    await applyNwsForecast(env, w, pt);
    expect(w.current.tempC).toBe(model);
    expect(w.current.label).toBeUndefined();
  });

  it('keeps the model’s feels-like offset when the station reports no wind chill / heat index', async () => {
    const w = base();
    const delta = w.current.feelsC - w.current.tempC;
    nwsRoutes({ obs: { KAUS: { timestamp: new Date(EVENING - 5 * 60_000).toISOString(), temperature: { value: 12 } } } });
    await applyNwsForecast(env, w, pt);
    expect(w.current.feelsC).toBeCloseTo(12 + delta, 5);
  });

  it('survives an NWS outage without touching the base forecast', async () => {
    const w = base();
    const snapshot = JSON.stringify(w.hourly);
    nwsRoutes({ failHourly: true });
    await applyNwsForecast(env, w, pt);
    expect(JSON.stringify(w.hourly)).toBe(snapshot);
  });
});
