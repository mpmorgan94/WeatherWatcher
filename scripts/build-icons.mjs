// Renders the "Window Cat" app icon (Pepper on the sill under the moon) in every size using sharp.
//   node scripts/build-icons.mjs
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';

const CAT = '#17141d';

function art() {
  return `
    <circle cx="256" cy="262" r="220" fill="url(#glow)"/>
    <path d="M136 410 V 250 A 120 120 0 0 1 376 250 V 410 Z" fill="#4a3833"/>
    <path d="M152 404 V 252 A 104 104 0 0 1 360 252 V 404 Z" fill="url(#glass)"/>
    <circle cx="310" cy="214" r="26" fill="#f6e2b1"/><circle cx="323" cy="205" r="23" fill="#2a3a69"/>
    <circle cx="196" cy="206" r="3.5" fill="#fff6dc"/><circle cx="226" cy="178" r="2.5" fill="#fff6dc"/><circle cx="286" cy="262" r="2.5" fill="#fff6dc"/>
    <path d="M152 380 C 200 362, 260 372, 300 366 S 350 360, 360 364 V 404 H 152 Z" fill="#151e3b"/>
    <rect x="250" y="144" width="12" height="260" fill="#4a3833"/>
    <rect x="152" y="290" width="208" height="12" fill="#4a3833"/>
    <rect x="116" y="402" width="280" height="26" rx="12" fill="#5a463f"/>
    <g transform="translate(186 248) scale(2)">
      <path d="M46 74 C 58 80, 58 94, 50 106" fill="none" stroke="${CAT}" stroke-width="7" stroke-linecap="round"/>
      <path d="M14 78 C 10 56, 18 38, 35 36 C 52 38, 60 56, 56 78 Z" fill="${CAT}"/>
      <circle cx="35" cy="26" r="15" fill="${CAT}"/>
      <path d="M22 19 L21 4 L32 13 Z M48 19 L49 4 L38 13 Z" fill="${CAT}"/>
    </g>`;
}

function svg({ rounded = false, scale = 1 } = {}) {
  const inset = (512 - 512 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="#2b3d7a"/><stop offset="1" stop-color="#0b1226"/></linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="#ffc77a" stop-opacity=".42"/><stop offset="1" stop-color="#ffc77a" stop-opacity="0"/></radialGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22325f"/><stop offset="1" stop-color="#5a68a0"/></linearGradient>
    <clipPath id="r"><rect width="512" height="512" rx="${rounded ? 114 : 0}"/></clipPath>
  </defs>
  <g clip-path="url(#r)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <g transform="translate(${inset} ${inset}) scale(${scale})">${art()}</g>
  </g>
</svg>`;
}

// Monochrome notification badge: a simple cat-head silhouette (Android uses only the alpha channel).
const badge = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <path d="M20 40 L18 12 L38 28 Q48 24 58 28 L78 12 L76 40 Q82 52 76 64 Q66 82 48 82 Q30 82 20 64 Q14 52 20 40 Z" fill="#fff"/>
</svg>`;

const out = 'public/icons';
mkdirSync(out, { recursive: true });
const full = Buffer.from(svg({ scale: 1.12 }));
const round = Buffer.from(svg({ rounded: true, scale: 1.12 }));
const mask = Buffer.from(svg({ scale: 0.95 }));
await sharp(round).resize(192, 192).png().toFile(`${out}/icon-192.png`);
await sharp(round).resize(512, 512).png().toFile(`${out}/icon-512.png`);
await sharp(mask).resize(512, 512).png().toFile(`${out}/maskable-512.png`);
await sharp(full).resize(180, 180).flatten({ background: '#0b1226' }).png().toFile(`${out}/apple-touch-icon.png`);
await sharp(round).resize(32, 32).png().toFile(`${out}/favicon-32.png`);
writeFileSync(`${out}/icon.svg`, svg({ rounded: true, scale: 1.12 }));
await sharp(Buffer.from(badge)).resize(96, 96).png().toFile(`${out}/badge-96.png`);
// Preview sheet for humans (not shipped).
const sizes = [180, 96, 60, 40];
const tiles = await Promise.all(sizes.map((s) => sharp(round).resize(s, s).png().toBuffer()));
const maskPrev = await sharp(mask).resize(180, 180).composite([{ input: Buffer.from('<svg width="180" height="180"><circle cx="90" cy="90" r="90" fill="#fff"/></svg>'), blend: 'dest-in' }]).png().toBuffer();
let x = 20;
const comps = tiles.map((input, i) => { const c = { input, left: x, top: 20 + (180 - sizes[i]) }; x += sizes[i] + 24; return c; });
comps.push({ input: maskPrev, left: x, top: 20 });
await sharp({ create: { width: x + 200, height: 220, channels: 4, background: '#1a1a22' } }).composite(comps).png().toFile('scripts/icon-preview.png');
console.log('Window Cat icons written to', out);
