// The arched window: an illustrated scene that reflects the real weather outside.
import { kind } from './icons.js';
import { Sky } from './sky.js';

const SKIES = {
  nightClear: ['#1a2752', '#2a3a6c', '#46528a'],
  nightCloud: ['#262f45', '#3a4560', '#545f78'],
  nightRain: ['#1d2b36', '#2c4452', '#46606c'],
  nightSnow: ['#1c3753', '#2f557a', '#5c84a6'],
  nightFire: ['#3b2a4a', '#7a4a48', '#c2724e'],
  dayClear: ['#5fa2dc', '#8fc1ea', '#d7e8f3'],
  dayCold: ['#8cbcdc', '#bcd9ea', '#eaf3f8'],
  dayCloud: ['#8b99ab', '#a9b5c3', '#cfd6de'],
  dayRain: ['#56697a', '#71838f', '#93a3ab'],
  daySnow: ['#a9bfd0', '#c9d8e3', '#eef3f7'],
};

/** Describe the scene for the current conditions. */
export function sceneFor(w, mood, thresholdC = 0) {
  const c = w?.current ?? { code: 0, isDay: false, tempC: 10 };
  const k = kind(c.code);
  const day = !!c.isDay;
  const freezing = c.tempC <= thresholdC + 0.25;
  const snowy = k === 'snow' || k === 'sleet' || (mood === 'snowed' && c.tempC <= 1);
  const wet = k === 'rain' || k === 'storm' || k === 'sleet';
  const cloudy = k === 'overcast' || k === 'fog';

  let sky;
  if (day) sky = snowy ? SKIES.daySnow : wet ? SKIES.dayRain : cloudy ? SKIES.dayCloud : freezing ? SKIES.dayCold : SKIES.dayClear;
  else sky = snowy || freezing ? SKIES.nightSnow : wet ? SKIES.nightRain : cloudy ? SKIES.nightCloud : mood === 'fireside' ? SKIES.nightFire : SKIES.nightClear;

  let ground;
  if (snowy || (freezing && !wet)) ground = { back: '#cfe1ec', front: '#e8f2f8', ink: '#335a74', capped: true };
  else if (!day) ground = mood === 'fireside' ? { back: '#3a2220', front: '#2a1814', ink: '#1a0f0c' } : wet ? { back: '#2b3f4a', front: '#1c2c35', ink: '#13222b' } : { back: '#202c52', front: '#151e3b', ink: '#0f1730' };
  else ground = wet ? { back: '#5f7a6a', front: '#4a6656', ink: '#2f4a3c' } : mood === 'linen' ? { back: '#b9c9a6', front: '#9fb58a', ink: '#6d8462' } : { back: '#7fa37a', front: '#5f8a5f', ink: '#3d5a44' };

  const effects = [];
  if (!day && (k === 'clear' || k === 'partly')) effects.push('stars');
  if (k === 'partly') effects.push('clouds');
  if (k === 'overcast') effects.push('clouds', 'overcast');
  if (k === 'fog') effects.push('fog');
  if (snowy && k !== 'clear' && k !== 'partly') effects.push('snow');
  if (wet) effects.push('rain');
  if (k === 'storm') effects.push('lightning');

  return {
    sky, ground, day, effects,
    heavy: [65, 67, 75, 82, 86, 95, 96, 99].includes(c.code),
    sun: day && (k === 'clear' || k === 'partly'),
    moon: !day && (k === 'clear' || k === 'partly'),
    frost: freezing || mood === 'snowed',
    condense: !freezing && c.tempC <= 7,
    hearth: mood === 'fireside',
    drops: wet,
    lit: !day || wet || cloudy,
    snowSill: snowy || freezing,
  };
}

function hills(g, lit) {
  const cap = g.capped ? '#ffffff' : g.ink;
  return `<svg class="hills" viewBox="0 0 278 110" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <path d="M0 62 C 50 42, 95 50, 140 58 S 230 46, 278 56 L278 110 L0 110Z" fill="${g.back}"/>
    <path d="M0 84 C 60 70, 120 78, 170 86 S 250 76, 278 80 L278 110 L0 110Z" fill="${g.front}"/>
    <path d="M36 84 l10 -26 l10 26Z M48 86 l8 -20 l8 20Z" fill="${g.ink}"/>
    <path d="M40 66 l6 -8 l6 8Z" fill="${cap}"/>
    <path d="M206 80 l11 -30 l11 30Z M222 82 l8 -20 l8 20Z" fill="${g.ink}"/>
    <path d="M211 59 l6 -9 l6 9Z" fill="${cap}"/>
    <rect x="150" y="68" width="22" height="16" fill="${g.ink}"/>
    <path d="M146 69 l15 -12 l15 12Z" fill="${g.capped ? '#ffffff' : g.ink}"/>
    <rect x="156" y="73" width="5" height="5" fill="${lit ? '#f2b45a' : '#e9d8b8'}"/>
    <rect x="165" y="61" width="3" height="7" fill="${g.ink}"/>
  </svg>`;
}

export function windowHtml(s) {
  const drops = s.drops
    ? Array.from({ length: 7 }, (_, i) => `<span class="drop" style="left:${8 + ((i * 37) % 84)}%;top:${4 + ((i * 23) % 40)}%;--d:${5 + (i % 3) * 2}s;--delay:${-i * 1.3}s"></span>`).join('')
    : '';
  return `
    <div class="window">
      <div class="glass" style="--sky: linear-gradient(180deg, ${s.sky[0]} 0%, ${s.sky[1]} 55%, ${s.sky[2]} 100%)">
        ${s.sun ? '<div class="sun"></div>' : ''}
        ${s.moon ? '<div class="moon"></div>' : ''}
        <canvas aria-hidden="true"></canvas>
        ${hills(s.ground, s.lit)}
        ${s.condense ? '<div class="condense"></div>' : ''}
        ${s.frost ? '<div class="frost"></div>' : ''}
        ${s.hearth ? '<div class="hearth-glow"></div>' : ''}
        ${drops}
        <div class="reflection"></div>
        <div class="mullion-v"></div><div class="mullion-h"></div>
      </div>
    </div>
    <div class="sill">${s.snowSill ? '<div class="snow"></div>' : ''}</div>`;
}

let current = null;
/** Start the animated layer inside the window that was just rendered. */
export function mountScene(root, s, animations = true) {
  current?.destroy();
  current = null;
  const canvas = root.querySelector('.glass canvas');
  if (!canvas) return;
  current = new Sky(canvas, { effects: s.effects, heavy: s.heavy, enabled: animations });
}
