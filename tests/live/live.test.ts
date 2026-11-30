// Live data sanity checks against the deployed app (real NWS / Open-Meteo / NHC data).
//   npm run test:live              (defaults to the production URL)
//   LIVE_URL=http://localhost:8787 npm run test:live
import { beforeAll, describe, expect, it } from 'vitest';

const BASE = (process.env.LIVE_URL || 'https://weather-watcher.mpmorgan94.workers.dev').replace(/\/$/, '');
const UA = { 'User-Agent': 'WeatherWatcher-PWA-tests/1.0' };
const HOUR = 3600_000;
const WMO = new Set([0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]);
const CATS = new Set(['freeze', 'winter', 'severe', 'flood', 'heat', 'wind', 'tropical', 'other']);

const PLACES = [
  { name: 'Austin, TX', lat: 30.2672, lon: -97.7431, us: true, tz: 'America/Chicago' },
  { name: 'Denver, CO', lat: 39.7392, lon: -104.9903, us: true, tz: 'America/Denver' },
  { name: 'Anchorage, AK', lat: 61.2181, lon: -149.9003, us: true, tz: 'America/Anchorage' },
  { name: 'Miami, FL', lat: 25.7617, lon: -80.1918, us: true, tz: 'America/New_York' },
  { name: 'San Juan, PR', lat: 18.4655, lon: -66.1057, us: true, tz: 'America/Puerto_Rico' },
  { name: 'Monterrey, MX', lat: 25.6866, lon: -100.3161, us: false, cc: 'MX', tz: 'America/Monterrey' },
  { name: 'Guadalajara, MX', lat: 20.6597, lon: -103.3496, us: false, cc: 'MX', tz: 'America/Mexico_City' },
  { name: 'Mexico City, MX', lat: 19.4326, lon: -99.1332, us: false, cc: 'MX', tz: 'America/Mexico_City' },
];

const getJson = async (path: string) => {
  const res = await fetch(`${BASE}${path}`);
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const results = new Map<string, any>();

beforeAll(async () => {
  for (const p of PLACES) {
    const q = new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), unit: 'F', fz: '32', ...(p.cc ? { cc: p.cc } : {}) });
    results.set(p.name, await getJson(`/api/weather?${q}`));
  }
}, 120_000);

describe.each(PLACES)('$name', (p) => {
  const r = () => results.get(p.name);

  it('responds with the right time zone and provider', () => {
    expect(r().status).toBe(200);
    const { place } = r().body;
    expect(place.tz).toBe(p.tz);
    expect(() => new Intl.DateTimeFormat('en-US', { timeZone: place.tz })).not.toThrow();
    if (p.us) expect(place.cc).toBe('US');
    else expect(place.cc).toBe(p.cc);
  });

  it('current conditions are physically plausible', () => {
    const c = r().body.weather.current;
    expect(c.tempC).toBeGreaterThan(-60); expect(c.tempC).toBeLessThan(55);
    expect(Math.abs(c.feelsC - c.tempC)).toBeLessThan(25);
    expect(c.humidity).toBeGreaterThanOrEqual(0); expect(c.humidity).toBeLessThanOrEqual(100);
    expect(c.windKph).toBeGreaterThanOrEqual(0); expect(c.windKph).toBeLessThan(250);
    expect(c.gustKph).toBeGreaterThanOrEqual(0);
    expect(c.windDir).toBeGreaterThanOrEqual(0); expect(c.windDir).toBeLessThanOrEqual(360);
    expect(c.pressureHpa).toBeGreaterThan(870); expect(c.pressureHpa).toBeLessThan(1090);
    expect(c.cloud).toBeGreaterThanOrEqual(0); expect(c.cloud).toBeLessThanOrEqual(100);
    expect(WMO.has(c.code)).toBe(true);
    if (c.dewC != null) expect(c.dewC).toBeLessThanOrEqual(c.tempC + 0.6);
    expect(Math.abs(Date.now() - c.t)).toBeLessThan(2 * HOUR); // fresh
  });

  it('hourly forecast: 7 days, contiguous hours starting now, sane values', () => {
    const h = r().body.weather.hourly;
    expect(h.length).toBeGreaterThanOrEqual(160);
    expect(h[0].t).toBeLessThanOrEqual(Date.now() + HOUR);
    expect(h[0].t).toBeGreaterThanOrEqual(Date.now() - 2 * HOUR);
    for (let i = 1; i < h.length; i++) expect(h[i].t - h[i - 1].t).toBe(HOUR);
    for (const x of h) {
      expect(x.tempC).toBeGreaterThan(-60); expect(x.tempC).toBeLessThan(55);
      expect(x.pop).toBeGreaterThanOrEqual(0); expect(x.pop).toBeLessThanOrEqual(100);
      expect(WMO.has(x.code)).toBe(true);
      expect(typeof x.isDay).toBe('boolean');
    }
    // No absurd hour-to-hour jumps (>12 °C in one hour)
    for (let i = 1; i < h.length; i++) expect(Math.abs(h[i].tempC - h[i - 1].tempC)).toBeLessThan(12);
  });

  it('daily forecast: 10 consecutive days with sane highs/lows and daylight', () => {
    const d = r().body.weather.daily;
    expect(d).toHaveLength(10);
    for (let i = 0; i < d.length; i++) {
      if (i) expect(Date.parse(d[i].date + 'T12:00:00Z') - Date.parse(d[i - 1].date + 'T12:00:00Z')).toBe(24 * HOUR);
      expect(d[i].maxC).toBeGreaterThanOrEqual(d[i].minC - 1.5); // NWS high vs model low can differ slightly
      expect(d[i].maxC - d[i].minC).toBeLessThan(35);
      expect(d[i].pop).toBeGreaterThanOrEqual(0); expect(d[i].pop).toBeLessThanOrEqual(100);
      expect(d[i].precipMm).toBeGreaterThanOrEqual(0);
      if (d[i].uv != null) { expect(d[i].uv).toBeGreaterThanOrEqual(0); expect(d[i].uv).toBeLessThan(16); }
      expect(d[i].sunrise).toBeLessThan(d[i].sunset);
      expect(WMO.has(d[i].code)).toBe(true);
    }
  });

  it('daily highs agree with the hourly forecast for the same day (within 4 °C)', () => {
    const { hourly, daily, tz } = r().body.weather;
    const ymd = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(t);
    let compared = 0;
    for (const day of daily.slice(1, 6)) {
      const hs = hourly.filter((h: any) => ymd(h.t) === day.date);
      if (hs.length < 24) continue;
      compared++;
      expect(Math.abs(Math.max(...hs.map((h: any) => h.tempC)) - day.maxC), `${day.date} high`).toBeLessThan(4);
      expect(Math.abs(Math.min(...hs.map((h: any) => h.tempC)) - day.minC), `${day.date} low`).toBeLessThan(5);
    }
    expect(compared).toBeGreaterThanOrEqual(3);
  });

  it('the current temperature fits within the surrounding forecast', () => {
    const { current, hourly } = r().body.weather;
    const near = hourly.slice(0, 3).map((h: any) => h.tempC);
    expect(current.tempC).toBeGreaterThan(Math.min(...near) - 6);
    expect(current.tempC).toBeLessThan(Math.max(...near) + 6);
  });

  it(p.us ? 'shows evidence of the official NWS overlay' : 'uses the global provider only (no NWS text)', () => {
    const { current, daily } = r().body.weather;
    const nwsText = !!current.label || daily.some((d: any) => d.text);
    expect(nwsText).toBe(p.us);
  });

  it('alerts are well-formed and unique', () => {
    const alerts = r().body.alerts;
    expect(Array.isArray(alerts)).toBe(true);
    expect(new Set(alerts.map((a: any) => a.id)).size).toBe(alerts.length);
    for (const a of alerts) {
      expect(CATS.has(a.category)).toBe(true);
      expect(['extreme', 'severe', 'moderate', 'minor']).toContain(a.severity);
      expect(['official', 'forecast']).toContain(a.source);
      expect(a.event.length).toBeGreaterThan(0);
      expect(a.summary.length).toBeLessThanOrEqual(240);
      if (a.source === 'official') expect(a.id).toMatch(p.us ? /^nws:/ : /^nhc:/);
      if (a.ends) expect(a.ends).toBeGreaterThan(Date.now() - HOUR);
    }
  });
});

describe('cross-checks against the original sources', () => {
  it('Austin hourly temps match the NWS hourly forecast (within 2 °F for 90% of hours)', async () => {
    const pt = await (await fetch('https://api.weather.gov/points/30.2672,-97.7431', { headers: UA })).json();
    const nws = await (await fetch(pt.properties.forecastHourly, { headers: UA })).json();
    const ours = results.get('Austin, TX').body.weather.hourly;
    const byT = new Map(ours.map((h: any) => [h.t, h.tempC]));
    const pairs = nws.properties.periods.slice(0, 48).map((p: any) => [p.temperature, byT.get(Date.parse(p.startTime))]).filter(([, o]: any) => o != null);
    expect(pairs.length).toBeGreaterThan(30);
    const close = pairs.filter(([n, o]: any) => Math.abs(n - (o * 9 / 5 + 32)) <= 2).length;
    expect(close / pairs.length).toBeGreaterThanOrEqual(0.9);
  });

  it('Monterrey hourly temps match Open-Meteo (within 1 °C for 90% of hours)', async () => {
    const om = await (await fetch('https://api.open-meteo.com/v1/forecast?latitude=25.6866&longitude=-100.3161&hourly=temperature_2m&timezone=auto&timeformat=unixtime&forecast_days=3')).json();
    const ours = results.get('Monterrey, MX').body.weather.hourly;
    const byT = new Map(ours.map((h: any) => [h.t, h.tempC]));
    const pairs = om.hourly.time.map((t: number, i: number) => [om.hourly.temperature_2m[i], byT.get(t * 1000)]).filter(([, o]: any) => o != null);
    expect(pairs.length).toBeGreaterThan(30);
    expect(pairs.filter(([a, b]: any) => Math.abs(a - b) <= 1).length / pairs.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe('other live endpoints', () => {
  it('search finds Austin (US) and Monterrey (MX)', async () => {
    const a = (await getJson('/api/geocode?q=Austin')).body;
    expect(a[0]).toMatchObject({ name: 'Austin', cc: 'US' });
    const m = (await getJson('/api/geocode?q=Monterrey')).body;
    expect(m.some((x: any) => x.cc === 'MX')).toBe(true);
  });
  it('reverse lookup names a US and a Mexican point', async () => {
    expect((await getJson('/api/reverse?lat=30.2672&lon=-97.7431')).body).toMatchObject({ name: 'Austin', cc: 'US' });
    expect((await getJson('/api/reverse?lat=25.6866&lon=-100.3161')).body).toMatchObject({ cc: 'MX' });
  });
  it('serves a valid VAPID public key (65-byte uncompressed P-256 point)', async () => {
    const k = (await getJson('/api/config')).body.vapidPublicKey;
    const raw = Buffer.from(k, 'base64url');
    expect(raw).toHaveLength(65);
    expect(raw[0]).toBe(4);
  });
  it('rejects bad input', async () => {
    expect((await getJson('/api/weather')).status).toBe(400);
    expect((await getJson('/api/weather?lat=999&lon=0')).status).toBe(400);
    expect((await getJson('/api/dev/cycle')).status).toBe(404);
  });
  it('icons are real PNGs of the right size', async () => {
    for (const [path, size] of [['/icons/icon-192.png', 192], ['/icons/icon-512.png', 512], ['/icons/maskable-512.png', 512], ['/icons/apple-touch-icon.png', 180], ['/icons/badge-96.png', 96]] as const) {
      const buf = Buffer.from(await (await fetch(`${BASE}${path}`)).arrayBuffer());
      expect(buf.subarray(1, 4).toString(), path).toBe('PNG');
      expect([buf.readUInt32BE(16), buf.readUInt32BE(20)], path).toEqual([size, size]);
    }
  });
  it('every file the service worker pre-caches exists', async () => {
    const sw = await (await fetch(`${BASE}/sw.js`)).text();
    const list = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(list.length).toBeGreaterThan(15);
    for (const path of list) expect((await fetch(`${BASE}${path}`)).status, path).toBe(200);
  });
  it('the manifest is installable', async () => {
    const m = (await getJson('/manifest.webmanifest?name=Weather%20Watcher')).body;
    expect(m).toMatchObject({ display: 'standalone', start_url: '/?source=pwa' });
    expect(m.icons.some((i: any) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);
  });
});
