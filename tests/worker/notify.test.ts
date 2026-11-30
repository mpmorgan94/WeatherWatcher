// End-to-end tests of the every-minute alert loop: real SQLite (schema.sql), real Web Push encryption,
// payloads decrypted exactly as a phone would. Upstream APIs are mocked with realistic fixtures.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ece from 'http_ece';
import { runAlertCycle } from '../../src/notify';
import { DEFAULT_PREFS } from '../../src/types';
import { makeD1 } from '../helpers/d1';
import { AUSTIN, EVENING, HOUR, MONTERREY, diurnal, makeSubscriber, makeVapid, nwsFeature, openMeteoPayload } from '../helpers/fixtures';
import { json, mockFetch } from '../helpers/net';

const F = (f: number) => ((f - 32) * 5) / 9;
const MIN = 60_000;

let env: any;
let features: any[];
let tempAt: (t: number) => number;
let pushStatus: number;
let pushes: { endpoint: string; headers: Record<string, string>; body: Uint8Array }[];
const subs = new Map<string, ReturnType<typeof makeSubscriber>>();

function addDevice(id: string, o: { prefs?: any; home?: any; current?: any; currentAt?: number; track?: boolean; endpoint?: string | null } = {}) {
  const sub = makeSubscriber();
  const endpoint = o.endpoint === undefined ? `https://push.example/${id}` : o.endpoint;
  if (endpoint) subs.set(endpoint, sub);
  env.DB.raw.prepare('INSERT INTO devices (id, endpoint, p256dh, auth, prefs, home, current, current_at, track, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(
    id, endpoint, sub.p256dh, sub.authB64, JSON.stringify({ ...DEFAULT_PREFS, ...(o.prefs ?? {}) }),
    JSON.stringify(o.home ?? { lat: AUSTIN.lat, lon: AUSTIN.lon, name: 'Austin', us: true, tz: AUSTIN.tz }),
    o.current ? JSON.stringify(o.current) : null, o.currentAt ?? null, o.track ? 1 : 0, 0, 0,
  );
}

/** Decrypt every push sent to a device and return the JSON payloads. */
const received = (id: string) => pushes.filter((p) => p.endpoint.endsWith(`/${id}`)).map((p) => {
  const sub = subs.get(p.endpoint)!;
  return JSON.parse(ece.decrypt(Buffer.from(p.body), { version: 'aes128gcm', privateKey: sub.ecdh, authSecret: sub.auth }).toString());
});
const sentKeys = (id: string) => env.DB.rows('SELECT key FROM sent WHERE device_id = ?', id).map((r: any) => r.key);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(EVENING);
  const vapid = await makeVapid();
  env = { DB: makeD1(), VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_JWK: vapid.privateJwk, VAPID_SUBJECT: 'https://weather.example' };
  features = [];
  tempAt = diurnal(8, 18); // mild: no forecast freeze
  pushStatus = 201;
  pushes = [];
  subs.clear();
  mockFetch([
    ['/alerts/active', () => json({ features })],
    ['/points/', (u) => (u.pathname.includes('25.68') ? json({}, 404) : json({ properties: { gridId: 'EWX', gridX: 1, gridY: 1, timeZone: AUSTIN.tz } }))],
    ['/gridpoints/', () => json({}, 500)],
    ['CurrentStorms.json', () => json({ activeStorms: [] })],
    ['api.open-meteo.com', (u) => json(openMeteoPayload({ now: Date.now(), place: u.searchParams.get('latitude')!.startsWith('25.') ? MONTERREY : AUSTIN, tempAt }))],
    ['push.example', (u, init) => { pushes.push({ endpoint: u.href, headers: init!.headers as any, body: init!.body as Uint8Array }); return new Response(null, { status: pushStatus }); }],
  ]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('official NWS alerts', () => {
  it('delivers a Freeze Warning once, with a readable, accurate notification', async () => {
    addDevice('d1');
    features = [nwsFeature({ id: 'fw1', event: 'Freeze Warning' })];
    const r = await runAlertCycle(env, EVENING);
    expect(r).toMatchObject({ devices: 1, places: 1, sent: 1 });
    const [n] = received('d1');
    expect(n.title).toBe('❄️ Freeze Warning');
    expect(n.body).toBe('Austin · Sub-freezing temperatures as low as 25 expected. From 10 PM this evening to 9 AM CST Tuesday.');
    expect(n).toMatchObject({ category: 'freeze', warning: true, tag: 'nws:fw1' });
    expect(n.url).toContain('alert=nws%3Afw1');
    expect(pushes[0].headers.Urgency).toBe('high');
    expect(Number(pushes[0].headers.TTL)).toBe(13 * 3600); // until the warning ends
    expect(sentKeys('d1')).toEqual(['nws:fw1']);
  });

  it('never sends the same alert twice', async () => {
    addDevice('d1');
    features = [nwsFeature({ id: 'fw1', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    await runAlertCycle(env, EVENING + MIN);
    await runAlertCycle(env, EVENING + 2 * MIN);
    expect(received('d1')).toHaveLength(1);
  });

  it('silently absorbs NWS updates to an alert already delivered', async () => {
    addDevice('d1');
    features = [nwsFeature({ id: 'fw1', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    features = [nwsFeature({ id: 'fw2', event: 'Freeze Warning', messageType: 'Update', references: [{ identifier: 'fw1' }] })];
    await runAlertCycle(env, EVENING + MIN);
    features = [nwsFeature({ id: 'fw3', event: 'Freeze Warning', messageType: 'Update', references: [{ identifier: 'fw2' }] })];
    await runAlertCycle(env, EVENING + 2 * MIN);
    expect(received('d1')).toHaveLength(1);
    expect(sentKeys('d1').sort()).toEqual(['nws:fw1', 'nws:fw2', 'nws:fw3']);
  });

  it('delivers an update as new when the device never saw the original', async () => {
    addDevice('d1');
    features = [nwsFeature({ id: 'fw2', event: 'Freeze Warning', messageType: 'Update', references: [{ identifier: 'fw1' }] })];
    await runAlertCycle(env, EVENING);
    expect(received('d1')).toHaveLength(1);
  });

  it('respects categories the user turned off', async () => {
    addDevice('d1', { prefs: { notify: { ...DEFAULT_PREFS.notify, wind: false } } });
    features = [nwsFeature({ id: 'w', event: 'Wind Advisory' }), nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    expect(received('d1').map((n) => n.tag)).toEqual(['nws:fw']);
  });

  it('only sends "other" alerts when they are serious', async () => {
    addDevice('d1');
    features = [nwsFeature({ id: 'sws', event: 'Special Weather Statement', severity: 'Minor' }), nwsFeature({ id: 'cem', event: 'Civil Emergency Message', severity: 'Extreme' })];
    await runAlertCycle(env, EVENING);
    expect(received('d1').map((n) => n.tag)).toEqual(['nws:cem']);
  });

  it('quiet hours hold advisories but let warnings through; held ones arrive after', async () => {
    addDevice('d1', { prefs: { quiet: { enabled: true, start: 19, end: 7 } } }); // 8 PM is inside
    features = [nwsFeature({ id: 'adv', event: 'Frost Advisory' }), nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    expect(received('d1').map((n) => n.tag)).toEqual(['nws:fw']);
    vi.setSystemTime(EVENING + 12 * HOUR); // 8 AM
    await runAlertCycle(env, EVENING + 12 * HOUR);
    expect(received('d1').map((n) => n.tag)).toEqual(['nws:fw', 'nws:adv']);
  });

  it('sends at most 4 per device per cycle; the rest follow next minute', async () => {
    addDevice('d1');
    features = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => nwsFeature({ id, event: 'Freeze Warning' }));
    await runAlertCycle(env, EVENING);
    expect(received('d1')).toHaveLength(4);
    await runAlertCycle(env, EVENING + MIN);
    expect(received('d1')).toHaveLength(6);
    expect(new Set(received('d1').map((n) => n.tag)).size).toBe(6);
  });

  it('clears a subscription the push service says is gone, and stops sending', async () => {
    addDevice('d1');
    pushStatus = 410;
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    expect(env.DB.rows('SELECT endpoint FROM devices')[0].endpoint).toBeNull();
    expect(sentKeys('d1')).toEqual([]);
    expect((await runAlertCycle(env, EVENING + MIN)).devices).toBe(0);
  });

  it('retries after a temporary push failure (not recorded as sent)', async () => {
    addDevice('d1');
    pushStatus = 503;
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    expect(sentKeys('d1')).toEqual([]);
    pushStatus = 201;
    await runAlertCycle(env, EVENING + MIN);
    expect(sentKeys('d1')).toEqual(['nws:fw']);
  });

  it('queries each unique place once, no matter how many devices watch it', async () => {
    for (const id of ['a', 'b', 'c']) addDevice(id);
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    const calls = (globalThis.fetch as any).mock.calls;
    const before = calls.length;
    const r = await runAlertCycle(env, EVENING + MIN);
    const alertCalls = calls.slice(before).filter((c: any[]) => String(c[0]).includes('/alerts/active'));
    expect(r).toMatchObject({ devices: 3, places: 1, sent: 3 });
    expect(alertCalls).toHaveLength(1);
  });

  it('skips everything when nobody has notifications on', async () => {
    addDevice('off', { endpoint: null });
    expect(await runAlertCycle(env, EVENING)).toEqual({ devices: 0, sent: 0 });
  });
});

describe('follow-me (current location)', () => {
  const dallas = { lat: 32.7767, lon: -96.797, name: 'Dallas', us: true, tz: AUSTIN.tz };
  it('also watches a fresh current location > 8 km from home, and labels it "Near you"', async () => {
    addDevice('d1', { track: true, current: dallas, currentAt: EVENING - HOUR });
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    const r = await runAlertCycle(env, EVENING);
    expect(r.places).toBe(2);
    const ns = received('d1');
    expect(ns).toHaveLength(1); // same NWS alert id covers both: sent once
    expect(ns[0].body.startsWith('Austin · ')).toBe(true);
  });
  it('ignores a current location older than 7 days, or when follow-me is off', async () => {
    addDevice('stale', { track: true, current: dallas, currentAt: EVENING - 8 * 24 * HOUR });
    addDevice('off', { track: false, current: dallas, currentAt: EVENING - HOUR });
    expect((await runAlertCycle(env, EVENING)).places).toBe(1);
  });
  it('treats a current location within 8 km of home as the same place', async () => {
    addDevice('d1', { track: true, current: { ...dallas, lat: AUSTIN.lat + 0.03, lon: AUSTIN.lon }, currentAt: EVENING - HOUR });
    expect((await runAlertCycle(env, EVENING)).places).toBe(1);
  });
});

describe('forecast freeze heads-up', () => {
  it('sends "Freeze tonight" with the forecast low in the user’s unit', async () => {
    tempAt = diurnal(F(28), F(45));
    addDevice('d1');
    await runAlertCycle(env, EVENING); // minute :00 → forecast check runs
    const [n] = received('d1');
    expect(n.title).toBe('❄️ Freeze tonight');
    expect(n.body).toMatch(/^Austin · Low near 28°F around \d{1,2} (AM|PM)\./);
    expect(n.warning).toBe(false);
    expect(pushes[0].headers.Urgency).toBe('high');
  });

  it('uses the user’s freeze line (36°F) and °C when chosen', async () => {
    tempAt = diurnal(F(34), F(50));
    addDevice('f32');
    addDevice('c36', { prefs: { freezeF: 36, unit: 'C' } });
    await runAlertCycle(env, EVENING);
    expect(received('f32')).toHaveLength(0);
    expect(received('c36')[0].body).toMatch(/Low near 1°C/);
  });

  it('only checks the forecast every 15 minutes', async () => {
    tempAt = diurnal(F(28), F(45));
    addDevice('d1');
    await runAlertCycle(env, EVENING + 7 * MIN);
    expect(received('d1')).toHaveLength(0);
    await runAlertCycle(env, EVENING + 15 * MIN);
    expect(received('d1')).toHaveLength(1);
  });

  it('stays quiet when an official freeze alert is already active (no doubling up)', async () => {
    tempAt = diurnal(F(28), F(45));
    addDevice('d1');
    features = [nwsFeature({ id: 'fw', event: 'Freeze Warning' })];
    await runAlertCycle(env, EVENING);
    expect(received('d1').map((n) => n.title)).toEqual(['❄️ Freeze Warning']);
  });

  it('can be turned off for US places, but stays on in Mexico (the only freeze source there)', async () => {
    tempAt = diurnal(F(28), F(45));
    addDevice('us', { prefs: { freezeForecast: false } });
    addDevice('mx', { prefs: { freezeForecast: false }, home: { lat: MONTERREY.lat, lon: MONTERREY.lon, name: 'Monterrey', us: false, tz: MONTERREY.tz } });
    await runAlertCycle(env, EVENING);
    expect(received('us')).toHaveLength(0);
    expect(received('mx').map((n) => n.title)).toEqual(['❄️ Freeze tonight']);
  });

  it('waits until morning to send a heads-up that is still far away', async () => {
    const t3am = EVENING + 7 * HOUR; // Tue 3 AM
    vi.setSystemTime(t3am);
    // Freezes Tuesday night (~20 h away), not tonight.
    tempAt = (t) => (t > t3am + 16 * HOUR && t < t3am + 26 * HOUR ? -2 : 8);
    addDevice('d1');
    await runAlertCycle(env, t3am);
    expect(received('d1')).toHaveLength(0);
    vi.setSystemTime(t3am + 5 * HOUR); // 8 AM
    await runAlertCycle(env, t3am + 5 * HOUR);
    expect(received('d1')).toHaveLength(1);
  });

  it('sends a close freeze immediately even in the middle of the night', async () => {
    const t2am = EVENING + 6 * HOUR;
    vi.setSystemTime(t2am);
    tempAt = (t) => (t > t2am + 2 * HOUR && t < t2am + 6 * HOUR ? -1 : 6);
    addDevice('d1');
    await runAlertCycle(env, t2am);
    expect(received('d1')).toHaveLength(1);
  });

  it('escalates once to a hard freeze, and never follows a hard freeze with a milder one', async () => {
    tempAt = diurnal(F(30), F(45));
    addDevice('d1');
    await runAlertCycle(env, EVENING);
    tempAt = diurnal(F(23), F(40)); // forecast worsens
    vi.setSystemTime(EVENING + 15 * MIN);
    await runAlertCycle(env, EVENING + 15 * MIN);
    tempAt = diurnal(F(30), F(45)); // and improves again
    vi.setSystemTime(EVENING + 30 * MIN);
    await runAlertCycle(env, EVENING + 30 * MIN);
    expect(received('d1').map((n) => n.title)).toEqual(['❄️ Freeze tonight', '❄️ Hard freeze tonight']);
  });
});

describe('housekeeping', () => {
  it('purges delivery records older than 21 days and expired cache rows at 10:07 UTC', async () => {
    const t = Date.UTC(2026, 11, 1, 10, 7);
    vi.setSystemTime(t);
    addDevice('d1');
    env.DB.raw.prepare('INSERT INTO sent VALUES (?,?,?)').run('d1', 'old', t - 22 * 24 * HOUR);
    env.DB.raw.prepare('INSERT INTO sent VALUES (?,?,?)').run('d1', 'recent', t - 2 * 24 * HOUR);
    env.DB.raw.prepare('INSERT INTO cache VALUES (?,?,?)').run('stale', '{}', t - 1);
    await runAlertCycle(env, t);
    expect(sentKeys('d1')).toEqual(['recent']);
    expect(env.DB.rows("SELECT key FROM cache WHERE key = 'stale'")).toHaveLength(0);
  });
});
