// Units + time formatting. All data arrives metric; the user's unit is applied here.
import { settings } from './state.js';

// The place currently on screen (home, or "near me"). Set by main.js.
let viewCc = null;
export const setViewCountry = (cc) => { viewCc = cc || null; };

export const unit = () => settings.get().unit === 'auto' ? autoUnit() : settings.get().unit;
/** The unit for notifications: the saved home place decides, not whatever is on screen right now. */
export const homeUnit = () => settings.get().unit === 'auto' ? autoUnit(settings.get().home?.cc) : settings.get().unit;
/** Auto units follow the place being viewed: °F for the US, °C elsewhere (e.g. Mexico). */
export function autoUnit(cc = viewCc ?? settings.get().home?.cc) {
  if (cc) return ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'LR', 'BS', 'BZ', 'KY', 'PW'].includes(cc.toUpperCase()) ? 'F' : 'C';
  return /-(US|LR|BS|BZ|KY|PW)\b/i.test(navigator.language || 'en-US') ? 'F' : 'C';
}

export const cToF = (c) => (c * 9) / 5 + 32;
export const tempVal = (c) => Math.round(unit() === 'F' ? cToF(c) : c);
export const temp = (c) => (c == null || Number.isNaN(c) ? '–' : `${tempVal(c)}°`);
export const tempU = (c) => `${tempVal(c)}°${unit()}`;
export const speed = (kph) => (unit() === 'F' ? `${Math.round(kph * 0.621)}` : `${Math.round(kph)}`);
export const speedUnit = () => (unit() === 'F' ? 'mph' : 'km/h');
export const precip = (mm) => (unit() === 'F' ? `${(mm / 25.4).toFixed(mm > 25 ? 1 : 2)} in` : `${mm.toFixed(mm < 10 ? 1 : 0)} mm`);
export const pressure = (hpa) => (unit() === 'F' ? `${(hpa * 0.02953).toFixed(2)}` : `${Math.round(hpa)}`);
export const pressureUnit = () => (unit() === 'F' ? 'inHg' : 'hPa');

const fmtCache = new Map();
function fmt(tz, opts) {
  const key = tz + JSON.stringify(opts);
  // English formatting to match the app's language, in the location's own time zone.
  if (!fmtCache.has(key)) fmtCache.set(key, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }));
  return fmtCache.get(key);
}
export const hour = (t, tz) => fmt(tz, { hour: 'numeric' }).format(t).replace(/\s?([AP])M/i, (_, p) => p.toLowerCase() + 'm');
export const clock = (t, tz) => fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(t);
export const weekday = (t, tz) => fmt(tz, { weekday: 'short' }).format(t);
export const dateLong = (t, tz) => fmt(tz, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);
export const localDate = (t, tz) => fmt(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t).reduce((a, p) => ({ ...a, [p.type]: p.value }), {});
export const localHour = (t, tz) => Number(fmt(tz, { hour: 'numeric', hourCycle: 'h23' }).format(t));

export function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} hr ago` : `${Math.round(h / 24)} d ago`;
}

export function compass(deg) {
  return ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(deg / 22.5) % 16];
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function flag(cc) {
  if (!cc || cc.length !== 2) return '📍';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 127397 + c.charCodeAt(0)));
}
