// Tiny persistent store for user settings.
const KEY = 'ww.settings';

export const DEFAULTS = {
  appName: 'Weather Watcher',
  theme: 'auto',
  unit: 'auto',
  animations: true,
  cats: true, // Hearthside cat companions
  home: null, // { lat, lon, name, region, cc }
  track: false, // also follow my current location
  view: 'home', // 'home' | 'here'
  checklist: {
    enabled: true,
    items: ['Drip indoor faucets', 'Open cabinets under sinks', 'Cover outdoor spigots', 'Bring pets and potted plants in', 'Cover garden beds'],
  },
  prefs: {
    notify: { freeze: true, winter: true, severe: true, flood: true, heat: true, wind: false, tropical: true, other: true },
    freezeF: 32,
    freezeForecast: true,
    quiet: { enabled: false, start: 22, end: 7 },
  },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, patch) {
  const out = { ...base };
  for (const [k, v] of Object.entries(patch ?? {})) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

function load() {
  try { return merge(DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return structuredClone(DEFAULTS); }
}

let state = load();
const subs = new Set();

export const settings = {
  get: () => state,
  set(patch) {
    state = merge(state, patch);
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
    subs.forEach((fn) => fn(state, patch));
  },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
};

export function deviceToken() {
  let t = null;
  try { t = localStorage.getItem('ww.token'); } catch {}
  if (!t) {
    t = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '');
    try { localStorage.setItem('ww.token', t); } catch {}
  }
  return t;
}

export const local = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
