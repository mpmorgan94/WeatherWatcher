// Service worker: offline shell, cached forecast fallback, and push notifications.
const VERSION = 'ww-v5';
const SHELL = [
  '/', '/css/app.css',
  '/js/main.js', '/js/api.js', '/js/cats.js', '/js/gestures.js', '/js/dashboard.js', '/js/format.js', '/js/icons.js', '/js/install.js', '/js/location.js',
  '/js/platform.js', '/js/push.js', '/js/scene.js', '/js/settings.js', '/js/sky.js', '/js/state.js', '/js/themes.js', '/js/ui.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/badge-96.png', '/icons/icon.svg', '/icons/apple-touch-icon.png',
  '/vendor/fonts/nunito-latin-wght-normal.woff2', '/vendor/fonts/fraunces-latin-soft-normal.woff2', '/vendor/fonts/fraunces-latin-soft-italic.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'ww-meta').map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || location.hostname === 'localhost') return; // no caching during local dev
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // map tiles etc. go straight to network
  if (url.pathname.startsWith('/api/')) return; // the app keeps its own forecast cache

  // App code + pages: network-first so a redeploy shows up immediately; cache is the offline fallback.
  const isCode = req.mode === 'navigate' || url.pathname.startsWith('/js/') || url.pathname.startsWith('/css/') || url.pathname === '/';
  if (isCode) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req.mode === 'navigate' ? '/' : req, copy)); }
          return res;
        })
        .catch(async () => (await caches.match(req.mode === 'navigate' ? '/' : req)) || caches.match('/')),
    );
    return;
  }
  // Static assets (icons, fonts, map library): cache-first.
  e.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/vendor/'))) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});

// ---------- Push ----------
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Weather alert', body: e.data?.text() }; }
  const title = d.title || 'Weather alert';
  const opts = {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: d.tag || 'ww',
    renotify: true,
    requireInteraction: !!d.warning,
    vibrate: d.warning ? [300, 120, 300, 120, 300] : [200, 100, 200],
    timestamp: d.ts || Date.now(),
    data: { url: d.url || '/', alert: d.tag },
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = all.find((c) => new URL(c.url).origin === location.origin);
    if (client) {
      await client.focus();
      const alert = new URL(url, location.origin).searchParams.get('alert');
      client.postMessage({ type: 'open-alert', alert });
      return;
    }
    await self.clients.openWindow(url);
  })());
});

// If the browser rotates the push subscription, re-register it so alerts keep flowing.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const meta = await caches.open('ww-meta');
    const tokRes = await meta.match('/__ww_token');
    if (!tokRes) return;
    const token = await tokRes.text();
    let sub = e.newSubscription;
    if (!sub) {
      const { vapidPublicKey } = await (await fetch('/api/config')).json();
      const s = (vapidPublicKey + '='.repeat((4 - (vapidPublicKey.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) });
    }
    await fetch('/api/device', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, subscription: sub.toJSON() }) });
  })());
});
