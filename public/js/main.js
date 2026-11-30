import { cachedWeather, fetchWeather, reverse, syncDevice } from './api.js';
import { pepperHtml, wirePetting } from './cats.js';
import { openAlertSheet, renderToday, renderWeek, thresholdC } from './dashboard.js';
import { ago, esc, localHour, setViewCountry } from './format.js';
import { disableZoom, initPullToRefresh } from './gestures.js';
import { injectDefs } from './icons.js';
import { openInstallSheet, showBanner } from './install.js';
import { getPosition, openLocationSheet } from './location.js';
import { isStandalone } from './platform.js';
import { enablePush, pushEnabled, pushStatus, refreshSubscription } from './push.js';
import { sceneFor, mountScene, windowHtml } from './scene.js';
import { queueSync, renderAlerts, wireAlerts } from './settings.js';
import { local, settings } from './state.js';
import { THEME_COLOR, resolveMood } from './themes.js';
import { toast } from './ui.js';

const view = document.getElementById('view');
const dock = document.getElementById('dock');
let data = null; // weather payload for the active place
let loading = null; // key of the place currently being fetched
let reqSeq = 0;
const keyOf = (p) => (p ? `${p.lat.toFixed(2)},${p.lon.toFixed(2)}` : '');
let pendingAlert = new URLSearchParams(location.search).get('alert');

injectDefs();

// ---------- Routing (#today, #week, #week/3, #alerts) ----------
function route() {
  const [tab, arg] = (location.hash.replace('#', '') || 'today').split('/');
  return { tab: ['today', 'week', 'alerts'].includes(tab) ? tab : 'today', arg: arg != null ? +arg : null };
}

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

// ---------- Mood & identity ----------
function currentMood() {
  return resolveMood(settings.get().theme, data?.weather, thresholdC());
}
function applyLook() {
  const s = settings.get();
  const mood = currentMood();
  document.documentElement.dataset.mood = mood;
  try { localStorage.setItem('ww.lastMood', mood); } catch {}
  document.getElementById('theme-color').content = THEME_COLOR[mood] || '#141d33';
  document.documentElement.classList.toggle('no-anim', !s.animations);
}

function applyIdentity() {
  const name = settings.get().appName || 'Weather Watcher';
  document.title = name;
  document.getElementById('apple-title').content = name;
  document.getElementById('manifest-link').href = `/manifest.webmanifest?name=${encodeURIComponent(name)}`;
  const p = activePlace();
  setViewCountry(p?.cc);
  const here = p?.role === 'here' && settings.get().home;
  document.getElementById('place-name').textContent = p ? (here ? `Near ${p.name || 'you'}` : p.name || (p.role === 'here' ? 'Current location' : 'Home')) : name;
  document.getElementById('place-pill').classList.toggle('is-here', !!here);
  const dateEl = document.getElementById('topbar-date');
  if (data?.weather) {
    const tz = data.weather.tz;
    const h = localHour(Date.now(), tz);
    const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
    dateEl.textContent = `${new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(Date.now())} ${part}`;
  } else dateEl.textContent = '';
}

function setDock(tab, show) {
  dock.classList.toggle('hidden', !show);
  dock.querySelectorAll('[data-tab]').forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}

// ---------- Pieces ----------
const LOADER = `<div class="loader"><svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
  <g><path class="steam" d="M24 22c-3-4 3-6 0-10"/><path class="steam" d="M32 22c-3-4 3-6 0-10"/><path class="steam" d="M40 22c-3-4 3-6 0-10"/></g>
  <path d="M14 28h34v12a14 14 0 0 1-14 14h-6a14 14 0 0 1-14-14Z"/><path d="M48 32h3a6 6 0 0 1 0 12h-4"/></svg>Brewing the forecast…</div>`;

function welcome() {
  const name = esc(settings.get().appName);
  const s = sceneFor(null, 'lamplight', 0);
  view.innerHTML = `
    <section class="welcome">
      <div class="hero rise"><div class="window-wrap">${windowHtml(s)}${pepperHtml('lamplight', false)}</div></div>
      <h1 class="rise" style="--i:1">${name}</h1>
      <p class="rise" style="--i:2">Pull up a chair. Cozy forecasts, and a gentle nudge before freezes, storms and other weather that matters.</p>
      <div class="actions rise" style="--i:3">
        <button class="btn btn-primary" id="w-gps">Use my location</button>
        <button class="btn btn-ghost" id="w-pick">Choose on a map</button>
      </div>
    </section>`;
  mountScene(view, s, settings.get().animations);
  wirePetting(view);
  view.querySelector('#w-pick').addEventListener('click', () => openLocationSheet({ onDone: () => { data = null; refresh(); } }));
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
      e.target.textContent = 'Use my location';
    }
  });
}

function promoCard() {
  if (pushEnabled() || local.get('ww.promoDismissed', 0) > Date.now() - 7 * 86400_000) return '';
  const st = pushStatus();
  if (!st.ok && st.reason !== 'ios-install') return '';
  const install = st.reason === 'ios-install';
  return `<section class="card rise" style="display:flex;gap:14px;align-items:center">
    <div class="lantern-icon off"><svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v3M14 3v3"/><path d="M7 9h10l-1.5 9a2 2 0 0 1-2 1.7h-3a2 2 0 0 1-2-1.7Z"/></svg></div>
    <div style="flex:1;min-width:0"><div style="font-weight:900">${install ? 'Add to Home Screen for alerts' : 'Light the lantern'}</div><div class="note-text">${install ? 'iPhone delivers alerts to Home Screen apps.' : 'Get freeze & storm alerts within minutes.'}</div></div>
    <button class="btn btn-primary btn-small" id="promo-go">${install ? 'How' : 'Turn on'}</button>
    <button class="icon-btn" id="promo-x" aria-label="Dismiss" style="width:36px;height:36px;background:none;color:var(--text-faint)">✕</button>
  </section>`;
}

function switcher() {
  const s = settings.get();
  const cur = currentPlace();
  if (!s.track || !s.home || !cur) return '';
  const here = s.view === 'here';
  return `<div class="place-switch"><div class="seg"><button data-view="home" aria-pressed="${!here}">${esc(s.home.name || 'Home')}</button><button data-view="here" aria-pressed="${here}">Near me · ${esc(cur.name || 'Here')}</button></div></div>`;
}

function countUp() {
  const el = view.querySelector('[data-count]');
  if (!el || !settings.get().animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = +el.dataset.count;
  const from = target + (target > 40 ? -8 : 8);
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 900);
    el.textContent = `${Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3)))}°`;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- Render ----------
let lastTab = null;
function render() {
  applyIdentity();
  const { tab, arg } = route();
  if (tab !== lastTab) { scrollTo({ top: 0 }); lastTab = tab; }
  const place = activePlace();

  if (tab === 'alerts') {
    setDock('alerts', true);
    view.innerHTML = renderAlerts();
    wireAlerts(view, { onLocation: () => { data = null; refresh(); }, rerender: render });
    return;
  }
  if (!place) { setDock(tab, false); data = null; applyLook(); welcome(); return; }
  setDock(tab, true);
  if (!data) { view.innerHTML = LOADER; return; }

  if (tab === 'week') {
    view.innerHTML = switcher() + renderWeek(data, arg ?? 0);
    view.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    view.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => history.replaceState(null, '', `#week/${b.dataset.day}`) || render()));
    wirePetting(view);
    return;
  }

  const out = renderToday(data, { switcher: switcher(), promo: promoCard(), mood: currentMood() });
  view.innerHTML = out.html;
  mountScene(view, out.scene, settings.get().animations);
  wirePetting(view);
  view.querySelectorAll('[data-alert]').forEach((b) => b.addEventListener('click', () => {
    const a = data.alerts.find((x) => x.id === b.dataset.alert);
    if (a) openAlertSheet(a, data.weather.tz);
  }));
  view.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  view.querySelector('#refresh-btn')?.addEventListener('click', () => refresh({ force: true }));
  view.querySelector('#promo-x')?.addEventListener('click', () => { local.set('ww.promoDismissed', Date.now()); render(); });
  view.querySelector('#promo-go')?.addEventListener('click', async () => {
    if (pushStatus().reason === 'ios-install') return openInstallSheet();
    try { await enablePush(); toast('The lantern is lit — alerts are on'); render(); } catch (err) { toast(err.message, 4500); }
  });
  const check = view.querySelector('[data-night]');
  check?.addEventListener('change', (e) => {
    const key = `ww.check.${check.dataset.night}`;
    const done = new Set(local.get(key, []));
    e.target.checked ? done.add(e.target.dataset.item) : done.delete(e.target.dataset.item);
    local.set(key, [...done]);
    const total = check.querySelectorAll('input').length;
    const n = check.querySelectorAll('input:checked').length;
    check.querySelector('#check-count').textContent = `${n} of ${total} done`;
    if (n === total) toast('All tucked in for the night ✨');
  });
  countUp();
  if (pendingAlert) {
    const a = data.alerts.find((x) => x.id === pendingAlert);
    pendingAlert = null;
    history.replaceState(null, '', location.pathname + location.hash);
    if (a) setTimeout(() => openAlertSheet(a, data.weather.tz), 400);
  }
}

/** Switch between the home place and "near me". Nothing from the other place may linger. */
function switchView(v) {
  settings.set({ view: v });
  data = cachedWeather(activePlace()); // null if never fetched → loader, never the other place's data
  render();
  refresh();
}

// ---------- Data ----------
async function refresh({ force = false } = {}) {
  const place = activePlace();
  if (!place) return render();
  const key = keyOf(place);
  if (!data || keyOf(data.place) !== key) data = cachedWeather(place);
  applyLook();
  render();
  if (loading === key) return; // this place is already on its way
  if (!force && data && Date.now() - data.fetchedAt < 5 * 60_000) return;
  loading = key;
  const seq = ++reqSeq;
  view.querySelector('#refresh-btn')?.classList.add('spinning');
  try {
    const fresh = await fetchWeather(place);
    // Drop a response for a place that's no longer on screen (e.g. tapped "Near me" mid-load).
    if (seq !== reqSeq || keyOf(activePlace()) !== key) return;
    data = fresh;
    applyLook();
    if (route().tab !== 'alerts') render();
  } catch {
    if (seq !== reqSeq) return;
    if (!data && route().tab !== 'alerts') {
      view.innerHTML = `<section class="card" style="margin-top:40px;text-align:center"><h2>The window’s fogged up</h2><p class="note-text" style="margin:8px 0 16px">${navigator.onLine ? 'Couldn’t reach the weather service. Try again in a moment.' : 'You appear to be offline.'}</p><button class="btn btn-primary" id="retry">Try again</button></section>`;
      view.querySelector('#retry')?.addEventListener('click', () => refresh({ force: true }));
    }
    if (data) toast('Showing the saved forecast — couldn’t refresh');
  } finally {
    if (seq === reqSeq) {
      loading = null;
      view.querySelector('#refresh-btn')?.classList.remove('spinning');
    }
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
    if (moved && activePlace()?.role === 'here') { data = null; refresh(); } else if (route().tab === 'today') render();
  } catch {
    /* permission revoked or unavailable — keep the fixed location */
  }
}

// ---------- Wiring ----------
document.getElementById('place-pill').addEventListener('click', () => {
  const p = activePlace();
  const viewingHere = p?.role === 'here' && settings.get().home ? p : null;
  openLocationSheet({ onDone: () => { data = null; refresh(); }, viewingHere, onShowHome: () => switchView('home') });
});
addEventListener('hashchange', () => render());

settings.subscribe((s, patch) => {
  if ('theme' in patch || 'animations' in patch) { applyLook(); if (route().tab === 'today') render(); }
  if ('cats' in patch && route().tab !== 'alerts') render();
  if ('appName' in patch) applyIdentity();
  if (patch.prefs?.freezeF !== undefined) { applyLook(); refresh({ force: true }); }
  if ('home' in patch) { queueSync(); data = null; }
  if ('track' in patch) {
    if (s.track) updateCurrentLocation(); else { local.del('ww.current'); if (s.view === 'here') settings.set({ view: 'home' }); syncDevice({ current: null }).catch(() => {}); }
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
      if (route().tab !== 'today') location.hash = '#today';
      refresh({ force: true });
    }
  });
}

// ---------- Boot ----------
disableZoom();
initPullToRefresh(() => refresh({ force: true }), { canPull: () => !!activePlace() && !!data && route().tab !== 'alerts' });
applyIdentity();
applyLook();
refresh();
updateCurrentLocation();
setTimeout(showBanner, 2500);
if (isStandalone()) document.documentElement.classList.add('standalone');
