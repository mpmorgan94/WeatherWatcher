// The Alerts tab: notifications, freeze line, checklist, place, mood, display and app name.
import { syncDevice, testPush } from './api.js';
import { autoUnit, esc } from './format.js';
import { canPromptInstall, openInstallSheet, promptInstall } from './install.js';
import { getPosition, loadMapLib, openLocationSheet } from './location.js';
import { isStandalone } from './platform.js';
import { disablePush, enablePush, pushEnabled, pushStatus } from './push.js';
import { settings } from './state.js';
import { MOODS, normalizeMood } from './themes.js';
import { switchHtml, toast } from './ui.js';

const ic = (d, extra = '') => `<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const CATEGORIES = [
  ['freeze', '#9cd2e8', ic('<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7"/>'), 'Freeze & frost', 'Freeze warnings, frost, wind chill'],
  ['winter', '#cfd3f2', ic('<path d="M7 13h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.3A2.9 2.9 0 0 0 7 13Z"/><path d="M9 17h.01M12 19h.01M15 17h.01"/>'), 'Winter storms', 'Snow, ice, blizzards'],
  ['severe', '#c9b8f0', ic('<path d="M7 14h10a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.3A2.9 2.9 0 0 0 7 14Z"/><path d="m12.5 14-2 4h3l-1.5 3"/>'), 'Severe storms', 'Tornadoes, hail, severe thunderstorms'],
  ['flood', '#8fc4e0', ic('<path d="M3 15c2 0 2-1.5 4.5-1.5S10 15 12 15s2.5-1.5 4.5-1.5S19 15 21 15M3 19c2 0 2-1.5 4.5-1.5S10 19 12 19s2.5-1.5 4.5-1.5S19 19 21 19"/><path d="M12 3s4 4.3 4 7a4 4 0 0 1-8 0c0-2.7 4-7 4-7Z"/>'), 'Flooding & heavy rain', 'Flash floods, flood warnings'],
  ['heat', '#ec8a62', ic('<path d="M12 3c1 3 4 4.5 4 9a4 4 0 0 1-8 0c0-2 1-3 1.5-4 .5 1.5 1.5 2 2.5 2 0-2-1-4 0-7Z"/>'), 'Extreme heat', 'Heat advisories, dangerous heat'],
  ['tropical', '#7fc8a0', ic('<path d="M12 12a3 3 0 1 0 0-.01M12 4a8 8 0 0 1 8 8M4 12a8 8 0 0 1 8-8M12 20a8 8 0 0 1-8-8M20 12a8 8 0 0 1-8 8"/>'), 'Hurricanes', 'Tropical storms, storm surge'],
  ['wind', '#b9b09f', ic('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/>'), 'Wind, fog & fire', 'High wind, dense fog, red flag'],
  ['other', '#f2d6a6', ic('<path d="M12 3 2.5 20h19Z"/><path d="M12 10v4M12 17h.01"/>'), 'Other emergencies', 'Only serious, high-impact alerts'],
];
const FREEZE_OPTS = [25, 28, 32, 34, 36];
const LANTERN = '<path d="M9 3h6M10 3v3M14 3v3"/><path d="M7 9h10l-1.5 9a2 2 0 0 1-2 1.7h-3a2 2 0 0 1-2-1.7Z"/><path d="M12 12.5c-.9 1-.9 2.2 0 3 .9-.8.9-2 0-3Z"/>';
const hours = (sel) => Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`}</option>`).join('');

let syncTimer;
export function queueSync() {
  if (!pushEnabled()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncDevice().catch(() => toast('Couldn’t save to the alert server — will retry.')), 700);
}

function statusBlock() {
  const st = pushStatus();
  const on = pushEnabled();
  if (!st.ok && st.reason === 'ios-install') {
    return `<div class="lantern-status"><div class="lantern-icon off">${ic(LANTERN)}</div><div class="grow" style="flex:1"><div class="label" style="font-weight:900">Install to get alerts</div><span class="hint" style="font-size:12.5px;color:var(--text-faint);font-weight:600">${st.text}</span></div><button class="btn btn-primary btn-small" data-act="install-how">How</button></div>`;
  }
  if (!st.ok) return `<div class="lantern-status"><div class="lantern-icon off">${ic(LANTERN)}</div><div style="flex:1"><div style="font-weight:900">Alerts unavailable</div><span style="font-size:12.5px;color:var(--text-faint);font-weight:600">${st.text}</span></div></div>`;
  return `<div class="lantern-status"><div class="lantern-icon ${on ? '' : 'off'}">${ic(LANTERN)}</div>
    <div style="flex:1"><div style="font-weight:900;font-size:16px">${on ? 'The lantern is lit' : 'Alerts are off'}</div><span style="font-size:12.5px;color:var(--text-faint);font-weight:600">${on ? 'Alerts reach this phone within minutes.' : 'Light it to get freeze & storm alerts here.'}</span></div>
    ${on ? '<button class="btn btn-ghost btn-small" data-act="test">Test</button>' : '<button class="btn btn-primary btn-small" data-act="push-on">Turn on</button>'}</div>
    ${on ? '<div style="text-align:right;margin-top:6px"><button class="link" data-act="push-off" style="font-size:13px;min-height:36px">Turn alerts off</button></div>' : ''}`;
}

export function renderAlerts() {
  const s = settings.get();
  const unitNow = s.unit === 'auto' ? autoUnit() : s.unit;
  const fzLabel = (v) => (unitNow === 'F' ? `${v}°` : `${Math.round(((v - 32) * 5) / 9)}°`);
  const pos = (i) => 8 + i * 21; // % positions for 5 notches
  const mood = normalizeMood(s.theme);
  return `
    <header class="page-head rise"><h1>Alerts &amp; settings</h1></header>

    <section class="card rise" id="status-block">${statusBlock()}</section>

    <section class="card rise" style="padding-bottom:8px">
      <div class="card-head"><h2>Wake me for…</h2></div>
      ${CATEGORIES.map(([k, col, svg, l, h]) => `<label class="row"><span class="cat-badge" style="background:${col}">${svg}</span><span class="grow"><span class="label">${l}</span><span class="hint">${h}</span></span>${switchHtml(`cat-${k}`, s.prefs.notify[k], l)}</label>`).join('')}
    </section>

    <section class="card rise">
      <div class="card-head"><h2>Your freeze line</h2><span class="serif" style="font-size:26px;color:var(--cold)" id="fz-now">${fzLabel(s.prefs.freezeF)}</span></div>
      <p class="note-text">Use a warmer line for tender plants, colder for pipes.</p>
      <div class="fz-line" role="radiogroup" aria-label="Freeze line">
        <div class="track"></div>
        ${FREEZE_OPTS.map((v, i) => `<button role="radio" aria-checked="${s.prefs.freezeF === v}" aria-pressed="${s.prefs.freezeF === v}" data-fz="${v}" style="left:${pos(i)}%" aria-label="${fzLabel(v)}"><i></i></button>`).join('')}
      </div>
      <div class="fz-labels">${FREEZE_OPTS.map((v, i) => `<span style="left:${pos(i)}%" class="${s.prefs.freezeF === v ? 'on' : ''}">${fzLabel(v)}${v === 25 ? ' pipes' : v === 36 ? ' plants' : ''}</span>`).join('')}</div>
      <label class="row" style="margin-top:8px"><span class="grow"><span class="label">Forecast heads-up</span><span class="hint">Warn me even without an official warning (common after the growing season ends)</span></span>${switchHtml('fz-forecast', s.prefs.freezeForecast, 'Forecast heads-up')}</label>
      <label class="row"><span class="grow"><span class="label">Freeze-prep checklist</span><span class="hint">Show “Before bed” on freeze nights</span></span>${switchHtml('check-on', s.checklist.enabled, 'Freeze-prep checklist')}</label>
      <div id="check-edit" style="${s.checklist.enabled ? '' : 'display:none'}">
        ${s.checklist.items.map((x, i) => `<div class="list-edit"><span>${esc(x)}</span><button class="icon-x" data-remove="${i}" aria-label="Remove ${esc(x)}">${ic('<path d="M6 6l12 12M18 6 6 18"/>')}</button></div>`).join('')}
        <form class="add-row" id="check-add"><label class="sr-only" for="check-new">New checklist item</label><input class="input" id="check-new" maxlength="60" placeholder="Add a task — e.g. Cover the lemon tree"><button class="btn btn-ghost btn-small" type="submit">Add</button></form>
      </div>
    </section>

    <section class="card rise">
      <div class="card-head"><h2>Quiet hours</h2></div>
      <label class="row" style="border-top:0"><span class="grow"><span class="label">Hold gentle alerts overnight</span><span class="hint">Warnings — tornado, freeze warning — always come through</span></span>${switchHtml('quiet-on', s.prefs.quiet.enabled, 'Quiet hours')}</label>
      <div class="inline-selects" id="quiet-times" style="${s.prefs.quiet.enabled ? '' : 'display:none'};padding-top:6px">From <select class="input" id="quiet-start" aria-label="Quiet hours start">${hours(s.prefs.quiet.start)}</select> to <select class="input" id="quiet-end" aria-label="Quiet hours end">${hours(s.prefs.quiet.end)}</select></div>
    </section>

    <section class="card rise">
      <div class="card-head"><h2>Where to watch</h2></div>
      <div class="mini-map" id="mini-map" aria-hidden="true"></div>
      <div style="display:flex;align-items:center;gap:12px">
        <div style="flex:1;min-width:0"><div class="serif" style="font-size:19px">${esc(s.home?.name || 'No place yet')}</div><span class="hint" style="font-size:12.5px;color:var(--text-faint);font-weight:600">${s.home ? esc([s.home.region, s.home.country].filter(Boolean).join(', ') || 'Your fixed spot') : 'Pick on a map or search'}</span></div>
        <button class="btn btn-primary btn-small" data-act="location">Change</button>
      </div>
      <label class="row" style="margin-top:8px"><span class="grow"><span class="label">Also follow me</span><span class="hint">Alerts where you are, updated whenever you open the app</span></span>${switchHtml('track', s.track, 'Also follow me')}</label>
    </section>

    <section class="card rise">
      <div class="card-head"><h2>Mood</h2></div>
      <div class="mood-grid">${MOODS.filter((m) => m.id !== 'auto').map((m) => `<button class="mood-opt" data-pick-mood="${m.id}" aria-pressed="${mood === m.id}"><span class="sw" style="background:${m.swatch}"></span>${m.name}</button>`).join('')}</div>
      <label class="row" style="margin-top:8px"><span class="grow"><span class="label">Match the weather</span><span class="hint">Snowed In on freeze nights, Rainy Window in storms, Fireside on chilly evenings</span></span>${switchHtml('mood-auto', mood === 'auto', 'Match the weather')}</label>
    </section>

    <section class="card rise">
      <div class="card-head"><h2>Display</h2></div>
      <label class="row" style="border-top:0"><span class="grow"><span class="label">Animations</span><span class="hint">Snow, rain and stars in the window, swaying tags</span></span>${switchHtml('anim', s.animations, 'Animations')}</label>
      <label class="row"><span class="grow"><span class="label">Cat companions</span><span class="hint">Pepper, Biscuit, Mochi and Smudge. Tap one to pet it. They tuck away during warnings.</span></span>${switchHtml('cats', s.cats !== false, 'Cat companions')}</label>
      <div class="row"><span class="grow"><span class="label">Units</span></span><div class="seg" id="unit-seg">${[['auto', 'Auto'], ['F', '°F'], ['C', '°C']].map(([v, l]) => `<button data-unit="${v}" aria-pressed="${s.unit === v}">${l}</button>`).join('')}</div></div>
    </section>

    <section class="card rise">
      <label for="app-name" class="serif" style="display:block;font-size:21px;font-weight:600;margin-bottom:10px">App name</label>
      <input class="input" id="app-name" maxlength="30" value="${esc(s.appName)}" placeholder="Weather Watcher">
      <p class="note-text" style="margin-top:10px">Changes inside the app right away. Your home-screen label is set when you install${isStandalone() ? ' — to rename it there, remove the app and add it again' : ' (on iPhone you can type any name in the Add to Home Screen screen)'}.</p>
    </section>

    ${isStandalone() ? '' : `<section class="card rise"><div class="row clickable" style="border-top:0" data-act="${canPromptInstall() ? 'install' : 'install-how'}"><span class="grow"><span class="label">Install the app</span><span class="hint">Home-screen icon, full screen, and push alerts</span></span><span class="link">${canPromptInstall() ? 'Install' : 'How'}</span></div></section>`}

    <section class="card rise">
      <div class="card-head"><h2>About</h2></div>
      <p class="note">US alerts come straight from the National Weather Service, checked every minute. Elsewhere (like Mexico), forecasts and hazards come from high-resolution global models plus NOAA’s National Hurricane Center. Forecasts by <a class="link" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) and <a class="link" href="https://www.weather.gov/" target="_blank" rel="noopener">NOAA/NWS</a>. Maps © <a class="link" href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, © OpenStreetMap contributors.</p>
    </section>`;
}

let miniMap = null;
export function wireAlerts(root, { onLocation, rerender }) {
  const s0 = settings.get();
  const $ = (q) => root.querySelector(q);
  const setPrefs = (patch) => { settings.set({ prefs: patch }); queueSync(); };

  root.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'push-on') {
      try { await enablePush(); toast('The lantern is lit — alerts are on'); } catch (err) { toast(err.message, 4500); }
      $('#status-block').innerHTML = statusBlock();
    } else if (act === 'push-off') {
      await disablePush(); toast('Alerts turned off'); $('#status-block').innerHTML = statusBlock();
    } else if (act === 'test') {
      try { await testPush(); toast('Test sent — check your notifications'); } catch (err) { toast(err.message, 4500); }
    } else if (act === 'location') {
      openLocationSheet({ onDone: onLocation });
    } else if (act === 'install') promptInstall();
    else if (act === 'install-how') openInstallSheet();
  });

  for (const [k] of CATEGORIES) $(`#cat-${k}`).addEventListener('change', (e) => setPrefs({ notify: { [k]: e.target.checked } }));
  root.querySelectorAll('[data-fz]').forEach((b) => b.addEventListener('click', () => {
    setPrefs({ freezeF: +b.dataset.fz });
    rerender();
  }));
  $('#fz-forecast').addEventListener('change', (e) => setPrefs({ freezeForecast: e.target.checked }));
  $('#check-on').addEventListener('change', (e) => { settings.set({ checklist: { enabled: e.target.checked } }); $('#check-edit').style.display = e.target.checked ? '' : 'none'; });
  root.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    const items = settings.get().checklist.items.filter((_, i) => i !== +b.dataset.remove);
    settings.set({ checklist: { items } });
    rerender();
  }));
  $('#check-add').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#check-new').value.trim();
    if (!v) return;
    settings.set({ checklist: { items: [...settings.get().checklist.items, v].slice(0, 12) } });
    rerender();
  });
  $('#quiet-on').addEventListener('change', (e) => { $('#quiet-times').style.display = e.target.checked ? '' : 'none'; setPrefs({ quiet: { enabled: e.target.checked } }); });
  $('#quiet-start').addEventListener('change', (e) => setPrefs({ quiet: { start: +e.target.value } }));
  $('#quiet-end').addEventListener('change', (e) => setPrefs({ quiet: { end: +e.target.value } }));
  $('#track').addEventListener('change', async (e) => {
    if (e.target.checked) {
      try { await getPosition(); } catch (err) { e.target.checked = false; toast(err.message, 4000); return; }
    }
    settings.set({ track: e.target.checked });
    queueSync();
  });
  root.querySelectorAll('[data-pick-mood]').forEach((b) => b.addEventListener('click', () => {
    settings.set({ theme: b.dataset.pickMood });
    root.querySelectorAll('[data-pick-mood]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    $('#mood-auto').checked = false;
  }));
  $('#mood-auto').addEventListener('change', (e) => {
    settings.set({ theme: e.target.checked ? 'auto' : document.documentElement.dataset.mood || 'lamplight' });
    rerender();
  });
  $('#anim').addEventListener('change', (e) => settings.set({ animations: e.target.checked }));
  $('#cats').addEventListener('change', (e) => { settings.set({ cats: e.target.checked }); toast(e.target.checked ? 'The cats are back 🐾' : 'The cats are napping elsewhere'); });
  $('#unit-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-unit]');
    if (!b) return;
    settings.set({ unit: b.dataset.unit });
    queueSync();
    rerender();
  });
  let nameTimer;
  $('#app-name').addEventListener('input', (e) => {
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => settings.set({ appName: e.target.value.trim().slice(0, 30) || 'Weather Watcher' }), 300);
  });

  // Mini map of the saved place (lazy, non-interactive).
  miniMap?.remove();
  miniMap = null;
  const home = s0.home;
  const el = $('#mini-map');
  if (home && el) {
    loadMapLib().then((ml) => {
      if (!el.isConnected) return;
      const light = document.documentElement.dataset.mood === 'linen';
      miniMap = new ml.Map({ container: el, style: `https://tiles.openfreemap.org/styles/${light ? 'positron' : 'fiord'}`, center: [home.lon, home.lat], zoom: 9.5, interactive: false, attributionControl: { compact: true } });
      const pin = document.createElement('div');
      pin.innerHTML = '<svg class="map-pin" viewBox="0 0 44 54" style="width:34px;height:42px"><path d="M22 52s-17-15-17-29a17 17 0 0 1 34 0c0 14-17 29-17 29Z" fill="#f2b45a" stroke="#fff" stroke-width="2.5"/><circle cx="22" cy="22" r="7" fill="#fff"/></svg>';
      new ml.Marker({ element: pin.firstElementChild, anchor: 'bottom' }).setLngLat([home.lon, home.lat]).addTo(miniMap);
    }).catch(() => { el.style.display = 'none'; });
  } else if (el) el.style.display = 'none';
}
