import { cachedWeather, fetchWeather, reverse, syncDevice } from './api.js';
import { openAlertSheet, renderDashboard } from './dashboard.js';
import { ago, esc } from './format.js';
import { disableZoom, initPullToRefresh } from './gestures.js';
import { injectDefs } from './icons.js';
import { showBanner, openInstallSheet } from './install.js';
import { getPosition, openLocationSheet } from './location.js';
import { isStandalone } from './platform.js';
import { enablePush, pushEnabled, pushStatus, refreshSubscription } from './push.js';
import { queueSync, openSettings } from './settings.js';
import { Sky } from './sky.js';
import { local, settings } from './state.js';
import { resolveLook, THEME_COLOR } from './themes.js';
import { toast } from './ui.js';

const view = document.getElementById('view');
const sky = new Sky(document.getElementById('sky'));
let data = null; // weather payload for the active place
let loading = false;
let pendingAlert = new URLSearchParams(location.search).get('alert');

injectDefs();

// ---------- Places ----------
const currentPlace = () => local.get('ww.current');
function activePlace() {
  const s = settings.get();
  const cur = currentPlace();
  if (s.view === 'here' && s.track && cur) return { ...cur, role: 'here' };
  if (s.home) return { ...s.home, role: 'home' };
  if (s.track && cur) return { ...cur, role: 'here' };
  return null;
}

// ---------- Look & identity ----------
function applyLook() {
  const s = settings.get();
  const look = resolveLook(s.theme, data?.weather);
  document.documentElement.dataset.theme = look.palette;
  if (s.theme === 'auto') try { localStorage.setItem('ww.lastMood', look.palette); } catch {}
  document.getElementById('theme-color').content = THEME_COLOR[look.palette] || '#131d40';
  document.documentElement.classList.toggle('no-anim', !s.animations);
  sky.set(look, s.animations);
}

function applyIdentity() {
  const name = settings.get().appName || 'Weather Watcher';
  document.title = name;
  document.getElementById('apple-title').content = name;
  document.getElementById('manifest-link').href = `/manifest.webmanifest?name=${encodeURIComponent(name)}`;
  const p = activePlace();
  document.getElementById('place-name').textContent = p ? (p.role === 'here' ? `${p.name || 'Current location'}` : p.name || 'Home') : name;
}

// ---------- Rendering ----------
function welcome() {
  const name = esc(settings.get().appName);
  view.innerHTML = `
    <section class="welcome">
      <div class="rise"><img class="logo" src="/icons/icon-512.png" alt=""></div>
      <h1 class="rise" style="--i:1">${name}</h1>
      <p class="rise" style="--i:2">Cozy forecasts and fast alerts for freezes, storms and other weather that matters.</p>
      <div class="actions rise" style="--i:3">
        <button class="btn btn-primary" id="w-gps">📍 Use my location</button>
        <button class="btn btn-ghost" id="w-pick">🗺️ Choose on a map</button>
      </div>
      <div class="features">
        <div class="feature rise" style="--i:4"><span>❄️</span><span>Freeze alerts within minutes — even when no official warning is issued</span></div>
        <div class="feature rise" style="--i:5"><span>⛈️</span><span>Severe storm, flood, heat & hurricane alerts you choose</span></div>
        <div class="feature rise" style="--i:6"><span>🎨</span><span>Themes that match the sky outside</span></div>
      </div>
    </section>`;
  view.querySelector('#w-pick').addEventListener('click', () => openLocationSheet({ onDone: refresh }));
  view.querySelector('#w-gps').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Finding you…';
    try {
      const p = await getPosition({ maximumAge: 60_000 });
      const r = await reverse(p.lat, p.lon).catch(() => ({ name: 'My place' }));
      settings.set({ home: { lat: p.lat, lon: p.lon, name: r.name, region: r.region, country: r.country, cc: r.cc } });
      refresh();
    } catch (err) {
      toast(err.message, 4500);
      e.target.disabled = false;
      e.target.textContent = '📍 Use my location';
    }
  });
}

function skeleton() {
  view.innerHTML = `<div style="padding-top:20px"><div class="skeleton" style="height:260px"></div><div class="skeleton" style="height:96px;margin-top:14px"></div><div class="skeleton" style="height:150px;margin-top:14px"></div><div class="skeleton" style="height:380px;margin-top:14px"></div></div>`;
}

function promoCard() {
  if (pushEnabled() || local.get('ww.promoDismissed', 0) > Date.now() - 7 * 86400_000) return '';
  const st = pushStatus();
  if (!st.ok && st.reason !== 'ios-install') return '';
  const install = st.reason === 'ios-install';
  return `<section class="card rise" style="--i:2;display:flex;gap:12px;align-items:center">
    <span style="font-size:30px">${install ? '📲' : '🔔'}</span>
    <div style="flex:1"><div style="font-weight:900">${install ? 'Add to Home Screen for alerts' : 'Turn on freeze alerts'}</div><div class="note">${install ? 'iPhone delivers alerts to Home Screen apps.' : 'Know about freezes & storms within minutes.'}</div></div>
    <button class="btn btn-primary btn-small" id="promo-go">${install ? 'How' : 'Turn on'}</button>
    <button class="x" id="promo-x" aria-label="Dismiss" style="color:var(--text-faint);font-size:18px;padding:4px">✕</button>
  </section>`;
}

function switcher() {
  const s = settings.get();
  const cur = currentPlace();
  if (!s.track || !s.home || !cur) return '';
  const here = s.view === 'here';
  return `<div class="place-switch rise"><div class="seg"><button data-view="home" aria-pressed="${!here}">🏡 ${esc(s.home.name || 'Home')}</button><button data-view="here" aria-pressed="${here}">🧭 ${esc(cur.name || 'Here')}</button></div></div>`;
}

function render() {
  applyIdentity();
  const place = activePlace();
  if (!place) { data = null; applyLook(); welcome(); return; }
  if (!data) { skeleton(); return; }
  view.innerHTML = renderDashboard(data, { switcher: switcher(), promo: promoCard() });
  view.querySelectorAll('[data-alert]').forEach((b) => b.addEventListener('click', () => {
    const a = data.alerts.find((x) => x.id === b.dataset.alert);
    if (a) openAlertSheet(a, data.weather.tz);
  }));
  view.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { settings.set({ view: b.dataset.view }); data = cachedWeather(activePlace()); render(); refresh(); }));
  view.querySelector('#refresh-btn')?.addEventListener('click', () => refresh({ force: true }));
  view.querySelector('#promo-x')?.addEventListener('click', () => { local.set('ww.promoDismissed', Date.now()); render(); });
  view.querySelector('#promo-go')?.addEventListener('click', async () => {
    if (pushStatus().reason === 'ios-install') return openInstallSheet();
    try { await enablePush(); toast('Alerts are on 🔔'); render(); } catch (err) { toast(err.message, 4500); }
  });
  countUp();
  if (pendingAlert) {
    const a = data.alerts.find((x) => x.id === pendingAlert);
    pendingAlert = null;
    history.replaceState(null, '', '/');
    if (a) setTimeout(() => openAlertSheet(a, data.weather.tz), 400);
  }
}

function countUp() {
  const el = view.querySelector('[data-count]');
  if (!el || !settings.get().animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = +el.dataset.count;
  const sup = el.querySelector('sup').outerHTML;
  const from = target - Math.sign(target || 1) * Math.min(12, Math.abs(target) + 4);
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 900);
    const e = 1 - Math.pow(1 - k, 3);
    el.innerHTML = Math.round(from + (target - from) * e) + sup;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Data ----------
async function refresh({ force = false } = {}) {
  const place = activePlace();
  if (!place) return render();
  if (!data || data.place?.lat?.toFixed(2) !== place.lat.toFixed(2)) data = cachedWeather(place);
  applyLook();
  render();
  if (loading) return;
  if (!force && data && Date.now() - data.fetchedAt < 5 * 60_000) return;
  loading = true;
  view.querySelector('#refresh-btn')?.classList.add('spinning');
  try {
    data = await fetchWeather(place);
    applyLook();
    render();
  } catch (e) {
    if (!data) view.innerHTML = `<div class="card" style="margin-top:30px;text-align:center"><div style="font-size:40px">🌧️</div><p style="font-weight:800">Couldn’t load the weather.</p><p class="note">${navigator.onLine ? 'Please try again in a moment.' : 'You appear to be offline.'}</p><button class="btn btn-primary" id="retry">Try again</button></div>`;
    view.querySelector('#retry')?.addEventListener('click', () => refresh({ force: true }));
    if (data) toast('Showing saved forecast — couldn’t refresh');
  } finally {
    loading = false;
    view.querySelector('#refresh-btn')?.classList.remove('spinning');
  }
}

/** Follow-me mode: update the current location whenever the app is opened. */
async function updateCurrentLocation() {
  if (!settings.get().track) return;
  const prev = currentPlace();
  if (prev && Date.now() - prev.at < 15 * 60_000) return;
  try {
    const p = await getPosition();
    const moved = !prev || Math.hypot(p.lat - prev.lat, p.lon - prev.lon) > 0.01;
    let next = { ...prev, lat: p.lat, lon: p.lon, at: Date.now() };
    if (moved) {
      const r = await reverse(p.lat, p.lon).catch(() => ({}));
      next = { lat: p.lat, lon: p.lon, name: r.name || 'Current location', region: r.region, cc: r.cc, at: Date.now() };
    }
    local.set('ww.current', next);
    if (pushEnabled()) syncDevice({ current: { lat: next.lat, lon: next.lon, name: next.name, cc: next.cc } }).catch(() => {});
    if (moved && activePlace()?.role === 'here') { data = null; refresh(); } else render();
  } catch {
    /* permission revoked or unavailable — keep the fixed location */
  }
}

// ---------- Wiring ----------
document.getElementById('settings-btn').addEventListener('click', () => openSettings({ onLocation: () => { data = null; refresh(); } }));
document.getElementById('place-pill').addEventListener('click', () => openLocationSheet({ onDone: () => { data = null; refresh(); } }));

settings.subscribe((s, patch) => {
  if ('theme' in patch || 'animations' in patch) applyLook();
  if ('appName' in patch) applyIdentity();
  if ('unit' in patch) render();
  if (patch.prefs?.freezeF !== undefined) refresh({ force: true });
  if ('home' in patch) { queueSync(); data = null; }
  if ('track' in patch) {
    if (s.track) updateCurrentLocation(); else { local.del('ww.current'); if (s.view === 'here') settings.set({ view: 'home' }); syncDevice({ current: null }).catch(() => {}); }
    render();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  refresh();
  updateCurrentLocation();
});
setInterval(() => {
  if (document.hidden) return;
  const el = document.getElementById('updated-ago');
  if (el && data) el.textContent = ago(data.fetchedAt);
  if (data && Date.now() - data.fetchedAt > 10 * 60_000) refresh();
}, 30_000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then(() => refreshSubscription().catch(() => {}));
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-alert') {
      pendingAlert = e.data.alert;
      refresh({ force: true });
    }
  });
}

// ---------- Boot ----------
disableZoom();
initPullToRefresh(() => refresh({ force: true }), { canPull: () => !!activePlace() && !!data });
applyIdentity();
applyLook();
refresh();
updateCurrentLocation();
setTimeout(showBanner, 2500);
if (isStandalone()) document.documentElement.classList.add('standalone');
