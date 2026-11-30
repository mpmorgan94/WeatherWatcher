import { syncDevice, testPush } from './api.js';
import { autoUnit, esc } from './format.js';
import { canPromptInstall, openInstallSheet, promptInstall } from './install.js';
import { openLocationSheet } from './location.js';
import { isStandalone } from './platform.js';
import { disablePush, enablePush, pushEnabled, pushStatus } from './push.js';
import { settings } from './state.js';
import { PRESETS } from './themes.js';
import { openSheet, switchHtml, toast } from './ui.js';

const CATEGORIES = [
  ['freeze', '❄️', 'Freeze & frost', 'Freeze warnings, frost, extreme cold & wind chill'],
  ['winter', '🌨️', 'Winter storms', 'Snow, ice storms, blizzards'],
  ['severe', '⛈️', 'Severe storms', 'Tornadoes, severe thunderstorms, hail'],
  ['flood', '🌊', 'Flooding & heavy rain', 'Flash floods, flood warnings'],
  ['heat', '🔥', 'Extreme heat', 'Heat advisories & dangerous heat'],
  ['tropical', '🌀', 'Hurricanes & tropical', 'Tropical storms, hurricanes, storm surge'],
  ['wind', '💨', 'Wind, fog & fire', 'High wind, dense fog, red flag/fire weather'],
  ['other', '⚠️', 'Other emergencies', 'Only serious, high-impact alerts'],
];
const FREEZE_OPTS = [36, 34, 32, 28, 25];
const hours = (sel) => Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`}</option>`).join('');

let syncTimer;
export function queueSync() {
  if (!pushEnabled()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncDevice().catch(() => toast('Couldn’t save to the alert server — will retry.')), 700);
}

export function openSettings({ onLocation } = {}) {
  const s = settings.get();
  const st = pushStatus();
  const on = pushEnabled();
  const unitNow = s.unit === 'auto' ? autoUnit() : s.unit;

  const notifBlock = () => {
    const st = pushStatus();
    const on = pushEnabled();
    if (!st.ok && st.reason === 'ios-install') {
      return `<div class="row"><span class="emoji">📲</span><div class="grow"><div class="label">Install to get alerts</div><div class="hint">${st.text}</div></div><button class="btn btn-primary btn-small" data-act="install-how">How</button></div>`;
    }
    if (!st.ok) return `<div class="row"><span class="emoji">🔕</span><div class="grow"><div class="label">Alerts unavailable</div><div class="hint">${st.text}</div></div></div>`;
    return `<div class="row"><span class="emoji">${on ? '🔔' : '🔕'}</span><div class="grow"><div class="label">${on ? 'Alerts are on' : 'Push alerts'}</div><div class="hint">${on ? 'Delivered within minutes of being issued.' : 'Get freeze & severe weather alerts on this device.'}</div></div>
      ${on ? `<button class="btn btn-ghost btn-small" data-act="push-off">Turn off</button>` : `<button class="btn btn-primary btn-small" data-act="push-on">Turn on</button>`}</div>
      ${on ? `<div class="row"><span class="emoji">🧪</span><div class="grow"><div class="label">Send a test alert</div><div class="hint">Make sure everything’s working.</div></div><button class="btn btn-ghost btn-small" data-act="test">Send</button></div>` : ''}`;
  };

  const sheet = openSheet({
    title: 'Settings',
    html: `
      <div class="sheet-section"><h4>Notifications</h4><div class="card" id="notif-block">${notifBlock()}</div></div>

      <div class="sheet-section"><h4>Alert me about</h4><div class="card">
        ${CATEGORIES.map(([k, e, l, h]) => `<div class="row"><span class="emoji">${e}</span><div class="grow"><div class="label">${l}</div><div class="hint">${h}</div></div>${switchHtml(`cat-${k}`, s.prefs.notify[k], l)}</div>`).join('')}
      </div></div>

      <div class="sheet-section"><h4>Freeze settings</h4><div class="card">
        <div class="row" style="display:block"><div class="label">Alert when it gets down to</div><div class="hint" style="margin-bottom:10px">Use a warmer number for tender plants, colder for pipes.</div>
          <div class="chips" id="fz-chips">${FREEZE_OPTS.map((v) => `<button class="chip" data-fz="${v}" aria-pressed="${s.prefs.freezeF === v}">${unitNow === 'F' ? `${v}°F` : `${Math.round(((v - 32) * 5) / 9)}°C`}</button>`).join('')}</div></div>
        <div class="row"><span class="emoji">🌡️</span><div class="grow"><div class="label">Forecast freeze heads-up</div><div class="hint">Also alert from the forecast — even when no official warning is issued (common after the growing season ends).</div></div>${switchHtml('fz-forecast', s.prefs.freezeForecast, 'Forecast freeze heads-up')}</div>
      </div></div>

      <div class="sheet-section"><h4>Quiet hours</h4><div class="card">
        <div class="row"><span class="emoji">🌙</span><div class="grow"><div class="label">Hold non-urgent alerts overnight</div><div class="hint">Warnings (tornado, freeze warning, etc.) always come through.</div></div>${switchHtml('quiet-on', s.prefs.quiet.enabled, 'Quiet hours')}</div>
        <div class="row inline-selects" id="quiet-times" style="${s.prefs.quiet.enabled ? '' : 'display:none'}">From <select class="input" id="quiet-start">${hours(s.prefs.quiet.start)}</select> to <select class="input" id="quiet-end">${hours(s.prefs.quiet.end)}</select></div>
      </div></div>

      <div class="sheet-section"><h4>Location</h4><div class="card">
        <div class="row clickable" data-act="location"><span class="emoji">🏡</span><div class="grow"><div class="label">${esc(s.home?.name || 'Choose a location')}</div><div class="hint">${s.home ? esc([s.home.region, s.home.country].filter(Boolean).join(', ') || 'Fixed location') : 'Pick on a map or search'}</div></div><span class="link">Change</span></div>
        <div class="row"><span class="emoji">🧭</span><div class="grow"><div class="label">Also alert me where I am</div><div class="hint">Updates when you open the app.</div></div>${switchHtml('track', s.track, 'Follow my location')}</div>
      </div></div>

      <div class="sheet-section"><h4>Theme</h4>
        <div class="theme-grid">${PRESETS.map((p) => `<button class="theme-opt" data-theme-id="${p.id}" aria-pressed="${s.theme === p.id}"><div class="theme-swatch" style="background:${p.swatch};--dot:${p.dot}"></div>${p.name}</button>`).join('')}</div>
        <p class="note" style="margin-top:10px">“Match weather” shifts colors with the sky — frosty when it’s cold, wet when it rains. Weather animations always reflect real conditions.</p>
      </div>

      <div class="sheet-section"><h4>Display</h4><div class="card">
        <div class="row"><span class="emoji">✨</span><div class="grow"><div class="label">Animations</div><div class="hint">Falling snow, rain, stars & more.</div></div>${switchHtml('anim', s.animations, 'Animations')}</div>
        <div class="row"><span class="emoji">🌡️</span><div class="grow"><div class="label">Units</div></div>
          <div class="seg" id="unit-seg">${[['auto', 'Auto'], ['F', '°F'], ['C', '°C']].map(([v, l]) => `<button data-unit="${v}" aria-pressed="${s.unit === v}">${l}</button>`).join('')}</div></div>
      </div></div>

      <div class="sheet-section"><h4>App name</h4><div class="card" style="padding:14px 16px">
        <input class="input" id="app-name" maxlength="30" value="${esc(s.appName)}" placeholder="Weather Watcher">
        <p class="note" style="margin:10px 0 2px">Changes the name inside the app right away. Your home-screen label is set when you install${isStandalone() ? ' — to rename it there, remove the app and add it again' : ' (on iPhone you can also type any name in the Add to Home Screen screen)'}.</p>
      </div></div>

      ${isStandalone() ? '' : `<div class="sheet-section"><h4>Install</h4><div class="card"><div class="row clickable" data-act="${canPromptInstall() ? 'install' : 'install-how'}"><span class="emoji">📲</span><div class="grow"><div class="label">Install the app</div><div class="hint">Home-screen icon, full screen, and push alerts.</div></div><span class="link">${canPromptInstall() ? 'Install' : 'How'}</span></div></div></div>`}

      <div class="sheet-section"><h4>About</h4>
        <p class="note">Alerts in the US come straight from the National Weather Service, checked every minute. Elsewhere (like Mexico), forecasts and hazards come from high-resolution global models plus NOAA’s National Hurricane Center. Forecast data by <a class="link" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) and <a class="link" href="https://www.weather.gov/" target="_blank" rel="noopener">NOAA/NWS</a>. Maps © <a class="link" href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>, © OpenStreetMap contributors.</p>
      </div>`,
  });
  const el = sheet.el;
  const $ = (q) => el.querySelector(q);

  const setPrefs = (patch) => { settings.set({ prefs: patch }); queueSync(); };

  el.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'push-on') {
      try { await enablePush(); toast('Alerts are on 🔔'); } catch (err) { toast(err.message, 4500); }
      $('#notif-block').innerHTML = notifBlock();
    } else if (act === 'push-off') {
      await disablePush(); toast('Alerts turned off'); $('#notif-block').innerHTML = notifBlock();
    } else if (act === 'test') {
      try { await testPush(); toast('Test sent — check your notifications'); } catch (err) { toast(err.message, 4500); }
    } else if (act === 'location') {
      sheet.close(); openLocationSheet({ onDone: onLocation });
    } else if (act === 'install') {
      promptInstall();
    } else if (act === 'install-how') {
      openInstallSheet();
    }
  });

  for (const [k] of CATEGORIES) $(`#cat-${k}`).addEventListener('change', (e) => setPrefs({ notify: { [k]: e.target.checked } }));
  $('#fz-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fz]');
    if (!b) return;
    el.querySelectorAll('[data-fz]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    setPrefs({ freezeF: +b.dataset.fz });
  });
  $('#fz-forecast').addEventListener('change', (e) => setPrefs({ freezeForecast: e.target.checked }));
  $('#quiet-on').addEventListener('change', (e) => { $('#quiet-times').style.display = e.target.checked ? '' : 'none'; setPrefs({ quiet: { enabled: e.target.checked } }); });
  $('#quiet-start').addEventListener('change', (e) => setPrefs({ quiet: { start: +e.target.value } }));
  $('#quiet-end').addEventListener('change', (e) => setPrefs({ quiet: { end: +e.target.value } }));
  $('#track').addEventListener('change', async (e) => {
    if (e.target.checked) {
      const { getPosition } = await import('./location.js');
      try { await getPosition(); } catch (err) { e.target.checked = false; toast(err.message, 4000); return; }
    }
    settings.set({ track: e.target.checked });
    queueSync();
  });
  el.querySelectorAll('[data-theme-id]').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-theme-id]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    settings.set({ theme: b.dataset.themeId });
  }));
  $('#anim').addEventListener('change', (e) => settings.set({ animations: e.target.checked }));
  $('#unit-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-unit]');
    if (!b) return;
    el.querySelectorAll('[data-unit]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    settings.set({ unit: b.dataset.unit });
    queueSync();
  });
  let nameTimer;
  $('#app-name').addEventListener('input', (e) => {
    clearTimeout(nameTimer);
    nameTimer = setTimeout(() => settings.set({ appName: e.target.value.trim().slice(0, 30) || 'Weather Watcher' }), 300);
  });
  return sheet;
}
