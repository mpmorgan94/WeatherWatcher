import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import ece from 'http_ece';
import worker from '../../src/index';
import { makeD1 } from '../helpers/d1';
import { AUSTIN, EVENING, MONTERREY, diurnal, makeSubscriber, makeVapid, nwsFeature, openMeteoPayload } from '../helpers/fixtures';
import { json, mockFetch } from '../helpers/net';

const F = (f: number) => ((f - 32) * 5) / 9;
let env: any;
let calls: ReturnType<typeof mockFetch>;
let features: any[];
const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as any;
const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://weather.example${path}`, init), env, ctx);
const TOKEN = 'c'.repeat(64);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(EVENING);
  const v = await makeVapid();
  env = { DB: makeD1(), ASSETS: { fetch: vi.fn(async () => new Response('static asset')) }, VAPID_PUBLIC_KEY: v.publicKey, VAPID_PRIVATE_JWK: v.privateJwk, VAPID_SUBJECT: 'https://weather.example' };
  features = [];
  calls = mockFetch([
    ['/points/30.2672,-97.7431', () => json({ properties: { gridId: 'EWX', gridX: 1, gridY: 1, timeZone: AUSTIN.tz, relativeLocation: { properties: { city: 'Austin', state: 'TX' } } } })],
    ['/points/', () => json({}, 404)],
    ['/gridpoints/', () => json({}, 500)],
    ['/alerts/active', () => json({ features })],
    ['CurrentStorms.json', () => json({ activeStorms: [] })],
    ['geocoding-api.open-meteo.com', () => json({ results: [{ name: 'Guadalajara', admin1: 'Jalisco', country: 'Mexico', country_code: 'MX', latitude: 20.677, longitude: -103.347, timezone: 'America/Mexico_City' }] })],
    ['api.open-meteo.com', (u) => json(openMeteoPayload({ now: EVENING, place: u.searchParams.get('latitude')!.startsWith('25.') ? MONTERREY : AUSTIN, tempAt: diurnal(F(29), F(50)) }))],
    ['geocoding-api.open-meteo.com', () => json({ results: [{ name: 'Guadalajara', admin1: 'Jalisco', country: 'Mexico', country_code: 'MX', latitude: 20.677, longitude: -103.347, timezone: 'America/Mexico_City' }] })],
    ['nominatim.openstreetmap.org', () => json({ address: { city: 'Monterrey', state: 'Nuevo León', country: 'Mexico', country_code: 'mx' } })],
    ['push.example', () => new Response(null, { status: 201 })],
  ]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('manifest', () => {
  it('uses the chosen name, sanitized and length-limited, with a sensible short name', async () => {
    const m = await (await call(`/manifest.webmanifest?name=${encodeURIComponent('<b>Kitty Weather Station For Grandma</b>')}`)).json();
    expect(m.name).toBe('bKitty Weather Station For Grandma/b');
    expect(m.name).not.toMatch(/[<>]/);
    expect(m.short_name.length).toBeLessThanOrEqual(14);
    expect(m.short_name).toBe('bKitty');
    const long = await (await call(`/manifest.webmanifest?name=${'x'.repeat(100)}`)).json();
    expect(long.name).toHaveLength(40);
  });
  it('defaults sensibly and is a valid installable manifest', async () => {
    const res = await call('/manifest.webmanifest');
    expect(res.headers.get('content-type')).toBe('application/manifest+json');
    const m = await res.json();
    expect(m).toMatchObject({ name: 'Weather Watcher', short_name: 'Weather', display: 'standalone', start_url: '/?source=pwa', scope: '/', id: '/' });
    expect(m.icons.map((i: any) => i.purpose)).toEqual(['any', 'any', 'maskable']);
    for (const i of m.icons) expect(existsSync(`public${i.src}`), i.src).toBe(true);
  });
});

describe('/api/weather', () => {
  it('rejects requests without valid coordinates', async () => {
    expect((await call('/api/weather')).status).toBe(400);
    expect((await call('/api/weather?lat=200&lon=0')).status).toBe(400);
    expect((await call('/api/weather?lat=&lon=')).status).toBe(400);
    expect((await call('/api/weather?lat=30')).status).toBe(400);
    expect((await call('/api/reverse')).status).toBe(400);
  });
  it('returns a normalized forecast plus forecast freeze alert for a US place', async () => {
    const d = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&unit=F&fz=32`)).json();
    expect(d.place).toMatchObject({ lat: AUSTIN.lat, cc: 'US', tz: 'America/Chicago' });
    expect(d.weather.hourly).toHaveLength(168);
    expect(d.alerts.map((a: any) => a.event)).toEqual(['Freeze tonight']);
    expect(d.alerts[0].summary).toMatch(/Low near 29°F/);
  });
  it('hides the forecast freeze when an official freeze alert is active', async () => {
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    const d = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&fz=32`)).json();
    expect(d.alerts.map((a: any) => a.id)).toEqual(['nws:fw']);
  });
  it('uses the freeze line and unit from the query', async () => {
    const d = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&unit=C&fz=25`)).json();
    expect(d.alerts).toEqual([]); // 29°F low is above a 25°F line
    const c = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&unit=C&fz=32`)).json();
    expect(c.alerts[0].summary).toMatch(/°C/);
  });
  it('clamps an absurd freeze line instead of calling every warm night a freeze', async () => {
    const hot = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&fz=95`)).json();
    expect(hot.alerts.every((a: any) => !/Low near (4\d|5\d)°F/.test(a.summary))).toBe(true);
    const bad = await (await call(`/api/weather?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}&fz=abc`)).json();
    expect(bad.alerts[0].summary).toMatch(/Low near 29°F/); // fell back to 32°F
  });
  it('routes Mexico to the global provider (no NWS alerts call)', async () => {
    const before = calls.length;
    const d = await (await call(`/api/weather?lat=${MONTERREY.lat}&lon=${MONTERREY.lon}&cc=MX`)).json();
    expect(d.place.tz).toBe('America/Monterrey');
    expect(calls.slice(before).some((c) => c.url.pathname.startsWith('/alerts'))).toBe(false);
  });
});

describe('geocoding', () => {
  it('maps search results and ignores 1-letter queries', async () => {
    expect(await (await call('/api/geocode?q=g')).json()).toEqual([]);
    const r = await (await call('/api/geocode?q=Guadalajara')).json();
    expect(r[0]).toEqual({ name: 'Guadalajara', region: 'Jalisco', country: 'Mexico', cc: 'MX', lat: 20.677, lon: -103.347, tz: 'America/Mexico_City' });
  });
  it('names US points from NWS (no third party) and others from Nominatim', async () => {
    const us = await (await call(`/api/reverse?lat=${AUSTIN.lat}&lon=${AUSTIN.lon}`)).json();
    expect(us).toMatchObject({ name: 'Austin', region: 'TX', cc: 'US' });
    expect(calls.some((c) => c.url.host === 'nominatim.openstreetmap.org')).toBe(false);
    const mx = await (await call('/api/reverse?lat=25.67&lon=-100.31')).json();
    expect(mx).toMatchObject({ name: 'Monterrey', cc: 'MX' });
    const nom = calls.find((c) => c.url.host === 'nominatim.openstreetmap.org')!;
    expect((nom.init!.headers as any)['User-Agent']).not.toMatch(/@|mailto/); // no personal contact by default
  });
});

describe('devices + test push', () => {
  it('validates input size and JSON', async () => {
    expect((await call('/api/device', { method: 'POST', body: '{not json' })).status).toBe(400);
    expect((await call('/api/device', { method: 'POST', body: '{}', headers: { 'content-length': '20000' } })).status).toBe(413);
    expect((await call('/api/device', { method: 'POST', body: JSON.stringify({ token: 'short' }) })).status).toBe(400);
  });
  it('registers a device and sends a test notification it can decrypt', async () => {
    const sub = makeSubscriber();
    const reg = await call('/api/device', { method: 'POST', body: JSON.stringify({ token: TOKEN, subscription: { endpoint: 'https://push.example/t', keys: { p256dh: sub.p256dh, auth: sub.authB64 } }, home: { lat: AUSTIN.lat, lon: AUSTIN.lon } }) });
    expect(reg.status).toBe(200);
    const res = await call('/api/test', { method: 'POST', body: JSON.stringify({ token: TOKEN }) });
    expect(await res.json()).toMatchObject({ ok: true, status: 201 });
    const push = calls.find((c) => c.url.host === 'push.example')!;
    const payload = JSON.parse(ece.decrypt(Buffer.from(push.init!.body as Uint8Array), { version: 'aes128gcm', privateKey: sub.ecdh, authSecret: sub.auth }).toString());
    expect(payload.title).toBe('❄️ Test alert');
  });
  it('refuses a test push for a device without notifications', async () => {
    expect((await call('/api/test', { method: 'POST', body: JSON.stringify({ token: TOKEN }) })).status).toBe(400);
  });
  it('deletes a device', async () => {
    await call('/api/device', { method: 'POST', body: JSON.stringify({ token: TOKEN }) });
    expect((await call('/api/device', { method: 'DELETE', body: JSON.stringify({ token: TOKEN }) })).status).toBe(200);
    expect(env.DB.rows('SELECT * FROM devices')).toHaveLength(0);
  });
});

describe('routing and safety', () => {
  it('blocks the dev-only cycle endpoint unless DEV_MODE=1', async () => {
    expect((await call('/api/dev/cycle')).status).toBe(404);
    env.DEV_MODE = '1';
    expect((await call('/api/dev/cycle')).status).toBe(200);
  });
  it('404s unknown API routes and serves everything else from static assets', async () => {
    expect((await call('/api/nope')).status).toBe(404);
    expect(await (await call('/index.html')).text()).toBe('static asset');
  });
  it('keeps working when the cache database fails (cache is best-effort)', async () => {
    env.DB = { prepare: () => { throw new Error('db down'); } };
    expect((await call('/api/geocode?q=Guadalajara')).status).toBe(200);
  });
  it('never leaks internal errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('secret upstream detail'); }));
    const res = await call('/api/geocode?q=Austin');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/secret/);
  });
  it('API responses are not cached', async () => {
    expect((await call('/api/config')).headers.get('cache-control')).toBe('no-store');
  });
  it('the cron trigger runs one alert cycle via waitUntil', async () => {
    ctx.waitUntil.mockClear();
    await worker.scheduled({ scheduledTime: EVENING, cron: '* * * * *' } as any, env, ctx);
    expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
    await ctx.waitUntil.mock.calls[0][0];
  });
});
