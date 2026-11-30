// Theme presets + the "match the weather" mood engine.
import { kind } from './icons.js';

export const PRESETS = [
  { id: 'auto', name: 'Match weather', swatch: 'linear-gradient(135deg,#3a7cc4,#1b2654 45%,#2e4d63 70%,#4384a8)', dot: '#ffe08a' },
  { id: 'midnight', name: 'Midnight', swatch: 'linear-gradient(160deg,#1b2654,#080d1f)', dot: '#ffe4ad' },
  { id: 'frost', name: 'Frost', swatch: 'linear-gradient(160deg,#4384a8,#0c2335)', dot: '#e9fbff' },
  { id: 'rain', name: 'Rainy day', swatch: 'linear-gradient(160deg,#2e4d63,#0d1923)', dot: '#7fd3e8' },
  { id: 'hearth', name: 'Hearth', swatch: 'linear-gradient(160deg,#5e3427,#1a0f0c)', dot: '#ffb877' },
  { id: 'aurora', name: 'Aurora', swatch: 'linear-gradient(160deg,#18525c,#08161f)', dot: '#8dffd0' },
  { id: 'storm', name: 'Thunder', swatch: 'linear-gradient(160deg,#3d315f,#110e21)', dot: '#c3a6ff' },
  { id: 'dawn', name: 'Dawn (light)', swatch: 'linear-gradient(160deg,#ffe6cf,#f9cbd3 55%,#d6c6f0)', dot: '#fff4c7' },
];

export const THEME_COLOR = {
  midnight: '#131d40', daybreak: '#2a5d9e', overcast: '#38425a', rain: '#223a4c', storm: '#2c2448', frost: '#2a6182',
  mist: '#4a5464', ember: '#6a3220', hearth: '#472820', aurora: '#14404b', dawn: '#fbd9d0',
};

/** Weather -> { palette, effects[], heavy } */
export function moodFor(w) {
  if (!w) return { palette: 'midnight', effects: ['stars'] };
  const c = w.current;
  const k = kind(c.code);
  const night = !c.isDay;
  const t = c.tempC;
  if (k === 'storm') return { palette: 'storm', effects: ['rain', 'lightning'], heavy: true };
  if (k === 'snow') return { palette: 'frost', effects: ['snow'], heavy: [75, 86].includes(c.code) };
  if (k === 'sleet') return { palette: 'frost', effects: ['rain', 'snow'] };
  if (k === 'rain') return { palette: 'rain', effects: ['rain'], heavy: [65, 82, 55].includes(c.code) };
  if (k === 'fog') return { palette: 'mist', effects: ['fog'] };
  if (t <= 1) return { palette: 'frost', effects: night ? ['stars', 'frost'] : ['frost'] };
  if (t >= 33 && !night) return { palette: 'ember', effects: ['sun', 'heat'] };
  if (k === 'overcast') return { palette: 'overcast', effects: ['clouds'] };
  if (k === 'partly') return { palette: night ? 'midnight' : 'daybreak', effects: night ? ['stars', 'clouds'] : ['sun', 'clouds'] };
  return { palette: night ? 'midnight' : 'daybreak', effects: night ? ['stars'] : ['sun'] };
}

/** Combine the user's preset with the live weather. Weather particles always reflect reality. */
export function resolveLook(preset, w) {
  const mood = moodFor(w);
  if (!preset || preset === 'auto') return mood;
  const effects = [...mood.effects];
  const calm = !effects.some((e) => ['rain', 'snow', 'fog', 'lightning'].includes(e));
  if (preset === 'hearth' && calm) effects.push('embers');
  if (preset === 'aurora' && calm && (!w || !w.current.isDay)) effects.push('aurora');
  if (preset === 'dawn') return { palette: 'dawn', effects: effects.filter((e) => e !== 'stars' && e !== 'aurora'), heavy: mood.heavy, light: true };
  return { palette: preset, effects, heavy: mood.heavy };
}
