// Hearthside moods + the "match the weather" engine.
import { kind } from './icons.js';

export const MOODS = [
  { id: 'auto', name: 'Match weather', swatch: 'conic-gradient(from 200deg, #24335f, #3c6585, #3b5866, #5e3427, #f4ead8, #24335f)' },
  { id: 'lamplight', name: 'Lamplight', swatch: 'radial-gradient(circle at 65% 30%, #f2b45a 0 14%, transparent 15%), linear-gradient(160deg, #24335f, #0f1626)' },
  { id: 'snowed', name: 'Snowed In', swatch: 'radial-gradient(circle at 65% 30%, #ffffff 0 12%, transparent 13%), linear-gradient(160deg, #3c6585, #0d1b29)' },
  { id: 'rainy', name: 'Rainy Window', swatch: 'repeating-linear-gradient(100deg, rgba(190,220,235,.35) 0 2px, transparent 2px 9px), linear-gradient(160deg, #3b5866, #13222b)' },
  { id: 'fireside', name: 'Fireside', swatch: 'radial-gradient(circle at 50% 85%, #ec8a62 0 18%, transparent 40%), linear-gradient(160deg, #5e3427, #1a0f0c)' },
  { id: 'linen', name: 'Linen', swatch: 'radial-gradient(circle at 65% 30%, #fff1c7 0 14%, transparent 15%), linear-gradient(160deg, #f4ead8, #c9cdef)' },
];

export const THEME_COLOR = { lamplight: '#141d33', snowed: '#11243a', rainy: '#1b313d', fireside: '#3a2019', linen: '#f5ecdd' };

// Older theme names from the first version of the app.
const LEGACY = { midnight: 'lamplight', frost: 'snowed', rain: 'rainy', storm: 'rainy', hearth: 'fireside', aurora: 'lamplight', dawn: 'linen' };
export const normalizeMood = (id) => (MOODS.some((m) => m.id === id) ? id : LEGACY[id] || 'auto');

/** Pick a mood from the live weather. `freezeC` is the user's freeze line. */
export function moodFor(w, freezeC = 0) {
  if (!w) return 'lamplight';
  const c = w.current;
  const k = kind(c.code);
  if (k === 'snow' || k === 'sleet' || c.tempC <= Math.max(freezeC, 0.5)) return 'snowed';
  if (k === 'rain' || k === 'storm') return 'rainy';
  if (!c.isDay && c.tempC < 10) return 'fireside';
  if (c.isDay && (k === 'clear' || k === 'partly') && c.tempC > 4) return 'linen';
  return 'lamplight';
}

export function resolveMood(pref, w, freezeC) {
  const p = normalizeMood(pref);
  return p === 'auto' ? moodFor(w, freezeC) : p;
}
