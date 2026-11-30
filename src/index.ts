import { deleteDevice, getDevice, sanitizePlace, upsertDevice } from './devices';
import { reversePlace, searchPlaces } from './geocode';
import { runAlertCycle } from './notify';
import { sendPush } from './push';
import type { Env } from './types';
import { fToC, json } from './util';
import { forecastAlerts, getWeather, officialAlerts, resolvePlace } from './weather';

// The manifest is generated so the user's chosen app name is used when they install.
// (Home-screen name + icon are captured at install time on both iOS and Android.)
function manifest(url: URL) {
  const name = (url.searchParams.get('name') || 'Weather Watcher').replace(/[<>]/g, '').slice(0, 40).trim() || 'Weather Watcher';
  const short = name.length > 14 ? name.split(/\s+/)[0].slice(0, 14) : name;
  const c = { theme: '#0e1630', bg: '#0b1226' };
  return {
    id: '/',
    name,
    short_name: short,
    description: 'Cozy forecasts and fast freeze & severe-weather alerts.',
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: c.bg,
    theme_color: c.theme,
    categories: ['weather', 'utilities'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

async function readJson(req: Request): Promise<any> {
  if (Number(req.headers.get('content-length') || 0) > 16_000) throw new Response('Too large', { status: 413 });
  try {
    return await req.json();
  } catch {
    throw new Response('Bad JSON', { status: 400 });
  }
}

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const q = url.searchParams;

  if (path === '/api/config') return json({ vapidPublicKey: env.VAPID_PUBLIC_KEY });

  if (path === '/api/weather') {
    const p = sanitizePlace({ lat: q.get('lat'), lon: q.get('lon'), name: q.get('name') ?? undefined, cc: q.get('cc') ?? undefined });
    if (!p) return json({ error: 'lat/lon required' }, 400);
    const unit = q.get('unit') === 'C' ? 'C' : 'F';
    // Freeze line in °F; clamp to the same 10–40 °F range the saved preferences allow.
    const fzRaw = Number(q.get('fz') ?? 32);
    const fz = Number.isFinite(fzRaw) ? Math.min(40, Math.max(10, fzRaw)) : 32;
    const place = await resolvePlace(env, p);
    const [weather, official] = await Promise.all([getWeather(env, place), officialAlerts(env, place).catch(() => [])]);
    const derived = forecastAlerts(weather, place, { thresholdC: fToC(fz), unit });
    // Hide forecast duplicates when an official alert of the same category is active.
    const officialCats = new Set(official.map((a) => a.category));
    const alerts = [...official, ...derived.filter((a) => !officialCats.has(a.category))];
    return json({ place: { lat: place.lat, lon: place.lon, name: place.name, cc: place.cc, tz: weather.tz }, weather, alerts });
  }

  if (path === '/api/geocode') return json(await searchPlaces(env, q.get('q') ?? ''));

  if (path === '/api/reverse') {
    const p = sanitizePlace({ lat: q.get('lat'), lon: q.get('lon') });
    if (!p) return json({ error: 'lat/lon required' }, 400);
    return json(await reversePlace(env, p.lat, p.lon));
  }

  if (path === '/api/device' && req.method === 'POST') return json(await upsertDevice(env, await readJson(req)));
  if (path === '/api/device' && req.method === 'DELETE') {
    await deleteDevice(env, (await readJson(req)).token);
    return json({ ok: true });
  }

  if (path === '/api/test' && req.method === 'POST') {
    const dev = await getDevice(env, (await readJson(req)).token);
    if (!dev?.endpoint) return json({ error: 'Notifications are not enabled on this device yet.' }, 400);
    const res = await sendPush(
      { endpoint: dev.endpoint, p256dh: dev.p256dh!, auth: dev.auth! },
      {
        title: '❄️ Test alert',
        body: "You're all set! Freeze and severe-weather alerts will land here within minutes.",
        tag: 'test',
        url: '/',
        category: 'freeze',
        severity: 'minor',
        ts: Date.now(),
      },
      { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: env.VAPID_PRIVATE_JWK, subject: env.VAPID_SUBJECT },
      { ttl: 600, urgency: 'high' },
    );
    if (res.gone) await env.DB.prepare('UPDATE devices SET endpoint = NULL WHERE id = ?').bind(dev.id).run();
    return json({ ok: res.ok, status: res.status, detail: res.body }, res.ok ? 200 : 502);
  }

  // Local-only: run one alert cycle on demand (DEV_MODE is set only in .dev.vars).
  if (path === '/api/dev/cycle' && env.DEV_MODE === '1') return json(await runAlertCycle(env, Date.now(), { forceForecast: true }));

  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(req, env, url);
      if (url.pathname === '/manifest.webmanifest') {
        return new Response(JSON.stringify(manifest(url)), {
          headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=300' },
        });
      }
      return env.ASSETS.fetch(req);
    } catch (e) {
      if (e instanceof Response) return e;
      console.error(e);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      runAlertCycle(env, event.scheduledTime).then(
        (r) => r.sent && console.log('alert cycle', JSON.stringify(r)),
        (e) => console.error('alert cycle failed', e),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
