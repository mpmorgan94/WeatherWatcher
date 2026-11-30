// Renders the app icon in every style + size from one SVG template using sharp.
//   node scripts/build-icons.mjs
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';

const STYLES = {
  midnight: { bg: ['#2b3d7a', '#101a3a', '#0b1226'], glow: '#ffcf8a', moon: '#ffe4ad', cloud: ['#ffffff', '#c9d5f5'], shade: '#8fa3d9', flake: '#bfe3ff', star: '#fff6dc' },
  frost:    { bg: ['#3d8fb0', '#15405a', '#0c2232'], glow: '#d9f6ff', moon: '#f2fdff', cloud: ['#ffffff', '#cbeefb'], shade: '#86bfd6', flake: '#ffffff', star: '#e9fbff' },
  hearth:   { bg: ['#7a3e2c', '#3a1f19', '#1f1210'], glow: '#ffb35c', moon: '#ffd08a', cloud: ['#fff3e4', '#ecc9ad'], shade: '#b98a70', flake: '#ffd29a', star: '#ffe2b8' },
  aurora:   { bg: ['#1d5f66', '#12303f', '#0a1a26'], glow: '#9dffd0', moon: '#effff7', cloud: ['#f4fdff', '#c2e3ea'], shade: '#7fb1bd', flake: '#c9fff0', star: '#eafff6', aurora: true },
  dawn:     { bg: ['#ffe2c6', '#f7bfc8', '#c9b6e8'], glow: '#fff4c7', moon: '#fff1b8', cloud: ['#ffffff', '#f3dbe6'], shade: '#d7aec4', flake: '#ffffff', star: '#ffffff', sun: true },
};

function flake(x, y, s, color) {
  const l = 15 * s;
  const lines = [0, 60, 120].map((a) => {
    const r = (a * Math.PI) / 180;
    const dx = Math.cos(r) * l, dy = Math.sin(r) * l;
    return `<line x1="${x - dx}" y1="${y - dy}" x2="${x + dx}" y2="${y + dy}"/>`;
  });
  return `<g stroke="${color}" stroke-width="${6.5 * s}" stroke-linecap="round">${lines.join('')}</g>`;
}

function art(c) {
  const stars = [[118, 118, 4.5], [182, 78, 3.2], [92, 214, 3], [432, 292, 3.4], [256, 104, 2.6], [446, 84, 2.4], [150, 170, 2]]
    .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c.star}" opacity="${c.sun ? 0.75 : 0.9}"/>`).join('');
  const aurora = c.aurora
    ? `<path d="M-20 210 C 90 120, 200 250, 300 170 S 470 120, 540 170 L540 250 C 450 200, 380 250, 290 240 S 100 210, -20 290 Z" fill="url(#aur)" opacity="0.55" filter="url(#soft)"/>`
    : '';
  const body = c.sun
    ? `<circle cx="340" cy="172" r="70" fill="${c.moon}"/>`
    : `<g mask="url(#crescent)"><circle cx="340" cy="172" r="72" fill="${c.moon}"/></g>`;
  return `
    ${aurora}
    ${stars}
    <circle cx="340" cy="172" r="175" fill="url(#glow)"/>
    ${body}
    <g filter="url(#shadow)">
      <g fill="url(#cloud)">
        <circle cx="198" cy="332" r="64"/>
        <circle cx="272" cy="298" r="86"/>
        <circle cx="350" cy="338" r="60"/>
        <rect x="146" y="330" width="262" height="66" rx="33"/>
      </g>
    </g>
    <path d="M 160 372 Q 270 398 396 372" stroke="${c.shade}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.35"/>
    ${flake(206, 444, 1, c.flake)}
    ${flake(290, 462, 0.8, c.flake)}
    ${flake(366, 438, 0.9, c.flake)}`;
}

function svg(style, { rounded = false, scale = 1 } = {}) {
  const c = STYLES[style];
  const inset = (512 - 512 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0" stop-color="${c.bg[0]}"/><stop offset="0.55" stop-color="${c.bg[1]}"/><stop offset="1" stop-color="${c.bg[2]}"/>
    </linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="${c.glow}" stop-opacity="0.55"/><stop offset="0.45" stop-color="${c.glow}" stop-opacity="0.16"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/></radialGradient>
    <linearGradient id="cloud" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.cloud[0]}"/><stop offset="1" stop-color="${c.cloud[1]}"/></linearGradient>
    <linearGradient id="aur" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5dffb5"/><stop offset="0.5" stop-color="#46d3ff"/><stop offset="1" stop-color="#b98bff"/></linearGradient>
    <mask id="crescent"><rect width="512" height="512" fill="#fff"/><circle cx="374" cy="146" r="64" fill="#000"/></mask>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="${c.sun ? 0.12 : 0.35}"/></filter>
    <filter id="soft"><feGaussianBlur stdDeviation="14"/></filter>
    <clipPath id="r"><rect width="512" height="512" rx="${rounded ? 114 : 0}"/></clipPath>
  </defs>
  <g clip-path="url(#r)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <g transform="translate(${inset} ${inset}) scale(${scale})">${art(c)}</g>
  </g>
</svg>`;
}

const badge = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <g stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none">
    <line x1="48" y1="10" x2="48" y2="86"/><line x1="15" y1="29" x2="81" y2="67"/><line x1="15" y1="67" x2="81" y2="29"/>
    <polyline points="38,16 48,26 58,16"/><polyline points="38,80 48,70 58,80"/>
  </g></svg>`;

const out = 'public/icons';
mkdirSync(out, { recursive: true });
const STYLE = 'midnight'; // other palettes are kept above for experimenting; the app ships one icon
const full = Buffer.from(svg(STYLE));
const round = Buffer.from(svg(STYLE, { rounded: true }));
const mask = Buffer.from(svg(STYLE, { scale: 0.8 }));
await sharp(round).resize(192, 192).png().toFile(`${out}/icon-192.png`);
await sharp(round).resize(512, 512).png().toFile(`${out}/icon-512.png`);
await sharp(mask).resize(512, 512).png().toFile(`${out}/maskable-512.png`);
await sharp(full).resize(180, 180).flatten({ background: STYLES[STYLE].bg[2] }).png().toFile(`${out}/apple-touch-icon.png`);
await sharp(round).resize(32, 32).png().toFile(`${out}/favicon-32.png`);
writeFileSync(`${out}/icon.svg`, svg(STYLE, { rounded: true }));
await sharp(Buffer.from(badge)).resize(96, 96).png().toFile(`${out}/badge-96.png`);
console.log('Icons written to', out);
