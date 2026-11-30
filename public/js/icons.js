// Hand-drawn, gently animated weather icons keyed by WMO weather code.

export function label(code, isDay = true) {
  const L = {
    0: isDay ? 'Sunny' : 'Clear', 1: isDay ? 'Mostly sunny' : 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy',
    45: 'Foggy', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow',
    77: 'Snow grains', 80: 'Showers', 81: 'Rain showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
    95: 'Thunderstorms', 96: 'Storms & hail', 99: 'Severe storms',
  };
  return L[code] ?? 'Fair';
}

export const kind = (code) => {
  if (code >= 95) return 'storm';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([56, 57, 66, 67].includes(code)) return 'sleet';
  if (code >= 51) return 'rain';
  if (code === 45 || code === 48) return 'fog';
  if (code === 3) return 'overcast';
  if (code === 1 || code === 2) return 'partly';
  return 'clear';
};

// Shared gradients, injected once.
export function injectDefs() {
  if (document.getElementById('wi-defs')) return;
  const div = document.createElement('div');
  div.innerHTML = `<svg id="wi-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <radialGradient id="wi-sun" cx="40%" cy="35%"><stop offset="0" stop-color="#fff2b0"/><stop offset="0.6" stop-color="#ffcd4d"/><stop offset="1" stop-color="#ffa733"/></radialGradient>
    <linearGradient id="wi-moon" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6dc"/><stop offset="1" stop-color="#ffd88a"/></linearGradient>
    <linearGradient id="wi-cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d4def3"/></linearGradient>
    <linearGradient id="wi-cloud-back" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dfe6f5"/><stop offset="1" stop-color="#aab7d3"/></linearGradient>
    <linearGradient id="wi-cloud-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c3cce0"/><stop offset="1" stop-color="#8592b0"/></linearGradient>
    <linearGradient id="wi-bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a6"/><stop offset="1" stop-color="#ffc21f"/></linearGradient>
  </defs></svg>`;
  document.body.prepend(div.firstElementChild);
}

const CLOUD = 'M11 26H34A9 9 0 0 0 35.5 8.1A12 12 0 0 0 13 7.5A9.3 9.3 0 0 0 11 26Z';
const cloud = (x, y, s, fill = 'wi-cloud', cls = 'cloud-a') =>
  `<g class="${cls}"><path d="${CLOUD}" transform="translate(${x} ${y}) scale(${s})" fill="url(#${fill})"/></g>`;

function sun(cx, cy, r) {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const r1 = r + 4, r2 = r + 9;
    return `<line x1="${cx + Math.cos(a) * r1}" y1="${cy + Math.sin(a) * r1}" x2="${cx + Math.cos(a) * r2}" y2="${cy + Math.sin(a) * r2}"/>`;
  }).join('');
  return `<g class="rays" style="transform-origin:${cx}px ${cy}px" stroke="#ffc94a" stroke-width="3" stroke-linecap="round">${rays}</g>
          <circle class="sun-core" cx="${cx}" cy="${cy}" r="${r}" fill="url(#wi-sun)"/>`;
}

function moon(cx, cy, r) {
  // Crescent: outer arc around the left, inner arc back with a smaller radius.
  return `<path class="moon" d="M${cx + r * 0.35} ${cy - r * 0.94} A${r} ${r} 0 1 0 ${cx + r * 0.94} ${cy + r * 0.35} A${r * 0.78} ${r * 0.78} 0 0 1 ${cx + r * 0.35} ${cy - r * 0.94}Z" fill="url(#wi-moon)"/>`;
}

const stars = () =>
  `<g fill="#fff6dc"><circle class="twinkle" cx="12" cy="14" r="1.6"/><circle class="twinkle" style="animation-delay:-1s" cx="52" cy="44" r="1.3"/><circle class="twinkle" style="animation-delay:-1.8s" cx="18" cy="46" r="1.1"/></g>`;

function drops(n, color = '#7cc7ff') {
  const xs = n >= 3 ? [22, 32, 42] : n === 2 ? [26, 38] : [32];
  return xs.map((x, i) => `<line class="drop" style="animation-delay:${-i * 0.38}s" x1="${x}" y1="46" x2="${x - 2}" y2="52" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`).join('');
}

function flakes(n) {
  const pts = n >= 3 ? [[22, 49], [32, 53], [42, 49]] : [[26, 50], [38, 50]];
  return pts.map(([x, y], i) =>
    `<g class="flake" style="animation-delay:${-i * 0.9}s"><g stroke="#ffffff" stroke-width="2" stroke-linecap="round">
      <line x1="${x}" y1="${y - 3.5}" x2="${x}" y2="${y + 3.5}"/><line x1="${x - 3}" y1="${y - 1.8}" x2="${x + 3}" y2="${y + 1.8}"/><line x1="${x - 3}" y1="${y + 1.8}" x2="${x + 3}" y2="${y - 1.8}"/></g></g>`).join('');
}

export function icon(code, isDay = true, cls = '') {
  const k = kind(code);
  const body = (inner) => `<svg class="wi ${cls}" viewBox="0 0 64 64" aria-hidden="true">${inner}</svg>`;
  const celestial = (cx, cy, r) => (isDay ? sun(cx, cy, r) : moon(cx, cy, r + 1) + stars());
  switch (k) {
    case 'clear':
      return body(isDay ? sun(32, 32, 13) : moon(32, 32, 15) + stars());
    case 'partly':
      return body(celestial(code === 1 ? 24 : 22, code === 1 ? 22 : 20, code === 1 ? 11 : 10) + cloud(code === 1 ? 20 : 14, code === 1 ? 28 : 24, code === 1 ? 0.95 : 1.1));
    case 'overcast':
      return body(cloud(4, 14, 0.95, 'wi-cloud-back', 'cloud-b') + cloud(14, 24, 1.1));
    case 'fog':
      return body(cloud(10, 10, 1.05) + `<g stroke="#dfe6f5" stroke-width="3" stroke-linecap="round" opacity="0.9"><line class="fog-line" x1="12" y1="44" x2="46" y2="44"/><line class="fog-line" style="animation-delay:-2s" x1="18" y1="51" x2="52" y2="51"/></g>`);
    case 'rain': {
      const n = [51, 61, 80].includes(code) ? 2 : 3;
      const peek = isDay && code >= 80 ? sun(44, 16, 8) : '';
      return body(peek + cloud(10, 14, 1.05, n === 3 ? 'wi-cloud-dark' : 'wi-cloud') + drops(n));
    }
    case 'sleet':
      return body(cloud(10, 14, 1.05, 'wi-cloud-dark') + drops(1) + flakes(2));
    case 'snow':
      return body(cloud(10, 12, 1.05) + flakes([71, 85].includes(code) ? 2 : 3));
    case 'storm':
      return body(cloud(10, 10, 1.05, 'wi-cloud-dark') + `<path class="bolt" d="M33 34 L26 47 H32 L29 58 L40 42 H34 L38 34Z" fill="url(#wi-bolt)"/>` + drops(2));
  }
  return body(sun(32, 32, 13));
}
