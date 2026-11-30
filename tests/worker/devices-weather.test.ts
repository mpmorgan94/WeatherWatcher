import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDevice, deviceId, getDevice, sanitizePlace, sanitizePrefs, upsertDevice } from '../../src/devices';
import { forecastAlerts, getWeather, officialAlerts, resolvePlace } from '../../src/weather';
import { DEFAULT_PREFS } from '../../src/types';
import { makeD1 } from '../helpers/d1';
import { AUSTIN, EVENING, HOUR, MONTERREY, diurnal, nwsFeature, openMeteoPayload } from '../helpers/fixtures';
import { json, mockFetch } from '../helpers/net';

let env: any;
const TOKEN = 'a'.repeat(64);
const point200 = () => json({ properties: { gridId: 'EWX', gridX: 1, gridY: 2, timeZone: 'America/Chicago', observationStations: 'https://api.weather.gov/s', relativeLocation: { properties: { city: 'Austin', state: 'TX' } } } });
beforeEach(() => { env = { DB: makeD1() }; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(EVENING); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sanitizePrefs', () => {
  it('fills defaults for missing/garbage input', () => {
    expect(sanitizePrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(sanitizePrefs('nope')).toEqual(DEFAULT_PREFS);
  });
  it('keeps valid values and rejects out-of-range ones', () => {
    const p = sanitizePrefs({ unit: 'C', freezeF: 36, freezeForecast: false, notify: { wind: true, freeze: 'yes' }, quiet: { enabled: 1, start: 23, end: 6 } });
    expect(p).toMatchObject({ unit: 'C', freezeF: 36, freezeForecast: false, quiet: { enabled: true, start: 23, end: 6 } });
    expect(p.notify.wind).toBe(true);
    expect(p.notify.freeze).toBe(true); // non-boolean ignored
    expect(sanitizePrefs({ freezeF: 99, unit: 'K', quiet: { start: 25, end: -1 } })).toMatchObject({ freezeF: 32, unit: 'F', quiet: { start: 22, end: 7 } });
    expect(sanitizePrefs({ freezeF: 5 }).freezeF).toBe(32);
  });
});

describe('sanitizePlace', () => {
  it('accepts the equator / prime meridian when actually given', () => {
    expect(sanitizePlace({ lat: 0, lon: 0 })).toMatchObject({ lat: 0, lon: 0 });
  });
  it('rounds coordinates to 4 decimals and trims strings', () => {
    expect(sanitizePlace({ lat: '30.267153', lon: -97.743061, name: 'x'.repeat(200), cc: 'us' })).toEqual({ lat: 30.2672, lon: -97.7431, name: 'x'.repeat(80), cc: 'US' });
  });
  it.each([[{ lat: 91, lon: 0 }], [{ lat: 0, lon: 181 }], [{ lat: 'abc', lon: 1 }], [null], [{}], [{ lat: null, lon: null }], [{ lat: '', lon: '' }], [{ lat: 30 }]])('rejects %j', (p) => expect(sanitizePlace(p)).toBeNull());
});

describe('deviceId', () => {
  it('hashes valid tokens and rejects short/long/non-string ones', async () => {
    const id = await deviceId(TOKEN);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).not.toContain(TOKEN);
    expect(await deviceId('short')).toBeNull();
    expect(await deviceId('x'.repeat(129))).toBeNull();
    expect(await deviceId(123)).toBeNull();
  });
});

describe('upsertDevice / getDevice / deleteDevice', () => {
  beforeEach(() => mockFetch([['/points/30.2672,-97.7431', point200], ['/points/', () => json({}, 404)]]));
  const sub = { endpoint: 'https://push.example/1', keys: { p256dh: 'BPk', auth: 'au' } };

  it('creates a device, resolving US coverage for the home place', async () => {
    const r = await upsertDevice(env, { token: TOKEN, subscription: sub, home: { lat: AUSTIN.lat, lon: AUSTIN.lon, name: 'Austin' }, prefs: { freezeF: 34 } });
    expect(r).toMatchObject({ push: true, home: { us: true, tz: 'America/Chicago', cc: 'US' }, prefs: { freezeF: 34 } });
    const row = await getDevice(env, TOKEN);
    expect(row!.endpoint).toBe(sub.endpoint);
    expect(JSON.parse(row!.home!).us).toBe(true);
  });

  it('marks Mexico as not US', async () => {
    const r = await upsertDevice(env, { token: TOKEN, home: { lat: MONTERREY.lat, lon: MONTERREY.lon, name: 'Monterrey', cc: 'MX' } });
    expect(r.home).toMatchObject({ us: false, cc: 'MX' });
  });

  it('merges partial updates without wiping other fields', async () => {
    await upsertDevice(env, { token: TOKEN, subscription: sub, home: { lat: AUSTIN.lat, lon: AUSTIN.lon }, prefs: { freezeF: 28 } });
    const r = await upsertDevice(env, { token: TOKEN, track: true });
    expect(r).toMatchObject({ push: true, track: true, prefs: { freezeF: 28 }, home: { lat: AUSTIN.lat } });
  });

  it('turning notifications off clears the endpoint but keeps preferences', async () => {
    await upsertDevice(env, { token: TOKEN, subscription: sub, prefs: { freezeF: 28 } });
    const r = await upsertDevice(env, { token: TOKEN, subscription: null });
    expect(r.push).toBe(false);
    expect((await getDevice(env, TOKEN))!.endpoint).toBeNull();
    expect(r.prefs.freezeF).toBe(28);
  });

  it('records when the current location was last seen, and clears it', async () => {
    const r = await upsertDevice(env, { token: TOKEN, current: { lat: AUSTIN.lat, lon: AUSTIN.lon } });
    expect((await getDevice(env, TOKEN))!.current_at).toBe(EVENING);
    expect(r.current).toMatchObject({ us: true });
    await upsertDevice(env, { token: TOKEN, current: null });
    expect((await getDevice(env, TOKEN))!.current).toBeNull();
  });

  it('rejects a non-https or oversized push endpoint (keeps the old one)', async () => {
    await upsertDevice(env, { token: TOKEN, subscription: sub });
    await upsertDevice(env, { token: TOKEN, subscription: { endpoint: 'http://evil.example', keys: { p256dh: 'a', auth: 'b' } } });
    expect((await getDevice(env, TOKEN))!.endpoint).toBe(sub.endpoint);
  });

  it('moves a push endpoint to the newest token (no duplicate devices)', async () => {
    await upsertDevice(env, { token: TOKEN, subscription: sub });
    await upsertDevice(env, { token: 'b'.repeat(64), subscription: sub });
    expect(env.DB.rows('SELECT id FROM devices WHERE endpoint = ?', sub.endpoint)).toHaveLength(1);
    expect(await getDevice(env, TOKEN)).toBeNull();
  });

  it('rejects a bad token with a 400', async () => {
    await expect(upsertDevice(env, { token: 'x' })).rejects.toMatchObject({ status: 400 });
  });

  it('deletes the device and its delivery history', async () => {
    await upsertDevice(env, { token: TOKEN, subscription: sub });
    const id = await deviceId(TOKEN);
    env.DB.raw.prepare('INSERT INTO sent VALUES (?, ?, ?)').run(id, 'nws:x', 1);
    await deleteDevice(env, TOKEN);
    expect(env.DB.rows('SELECT * FROM devices')).toHaveLength(0);
    expect(env.DB.rows('SELECT * FROM sent')).toHaveLength(0);
  });
});

describe('resolvePlace (provider routing)', () => {
  it('uses NWS’s answer when it has one', async () => {
    mockFetch([['/points/', point200]]);
    expect(await resolvePlace(env, { lat: AUSTIN.lat, lon: AUSTIN.lon, cc: 'MX' })).toMatchObject({ us: true });
  });
  it('falls back to the country code when NWS is down', async () => {
    mockFetch([['/points/', () => json({}, 500)]]);
    expect(await resolvePlace(env, { lat: 18.4, lon: -66.1, cc: 'PR' })).toMatchObject({ us: true });
    expect(await resolvePlace(env, { lat: 25.7, lon: -100.3, cc: 'MX' })).toMatchObject({ us: false });
    expect(await resolvePlace(env, { lat: 25.7, lon: -100.3 })).toMatchObject({ us: false });
  });
});

describe('getWeather + officialAlerts', () => {
  it('serves the cached forecast for 5 minutes', async () => {
    const calls = mockFetch([['/points/', () => json({}, 404)], ['api.open-meteo.com', () => json(openMeteoPayload({ now: EVENING, place: MONTERREY }))]]);
    const place = { lat: MONTERREY.lat, lon: MONTERREY.lon, us: false };
    const a = await getWeather(env, place);
    await getWeather(env, place);
    expect(calls.filter((c) => c.url.host === 'api.open-meteo.com')).toHaveLength(1);
    vi.setSystemTime(EVENING + 6 * 60_000);
    await getWeather(env, place);
    expect(calls.filter((c) => c.url.host === 'api.open-meteo.com')).toHaveLength(2);
    expect(a.tz).toBe('America/Monterrey');
    expect(a.hourly).toHaveLength(168);
    expect(a.daily).toHaveLength(10);
  });

  it('asks Open-Meteo for exactly the fields the app uses, in metric, local time zone', async () => {
    const calls = mockFetch([['api.open-meteo.com', () => json(openMeteoPayload({ now: EVENING, place: MONTERREY }))]]);
    await getWeather(env, { lat: MONTERREY.lat, lon: MONTERREY.lon, us: false });
    const q = calls[0].url.searchParams;
    expect(q.get('timezone')).toBe('auto');
    expect(q.get('timeformat')).toBe('unixtime');
    expect(q.get('wind_speed_unit')).toBe('kmh');
    expect(q.get('forecast_days')).toBe('10');
    expect(q.get('hourly')!.split(',')).toEqual(expect.arrayContaining(['temperature_2m', 'precipitation_probability', 'weather_code', 'is_day']));
  });

  it('US places get NWS alerts; non-US places get NHC storms', async () => {
    const calls = mockFetch([
      ['/alerts/active', () => json({ features: [nwsFeature({ id: 'fw', event: 'Freeze Warning' })] })],
      ['CurrentStorms.json', () => json({ activeStorms: [] })],
    ]);
    expect((await officialAlerts(env, { lat: AUSTIN.lat, lon: AUSTIN.lon, us: true }))[0].id).toBe('nws:fw');
    expect(await officialAlerts(env, { lat: MONTERREY.lat, lon: MONTERREY.lon, us: false })).toEqual([]);
    expect(calls.map((c) => c.url.host)).toEqual(['api.weather.gov', 'www.nhc.noaa.gov']);
  });

  it('forecastAlerts: freeze for every place; extra hazards only outside the US', async () => {
    mockFetch([['api.open-meteo.com', () => json(openMeteoPayload({ now: EVENING, place: MONTERREY, tempAt: diurnal(-2, 8), precipAt: () => 5 }))]]);
    const w = await getWeather(env, { lat: MONTERREY.lat, lon: MONTERREY.lon, us: false });
    const mx = forecastAlerts(w, { lat: MONTERREY.lat, lon: MONTERREY.lon, us: false }, { thresholdC: 0, unit: 'C' });
    const us = forecastAlerts(w, { lat: MONTERREY.lat, lon: MONTERREY.lon, us: true }, { thresholdC: 0, unit: 'C' });
    expect(mx.map((a) => a.category).sort()).toEqual(['flood', 'freeze']); // 120 mm/day of rain + freeze
    expect(us.map((a) => a.category)).toEqual(['freeze']);
  });
});
