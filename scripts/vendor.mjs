// Copies third-party browser files into public/vendor so the app has no CDN dependency.
import { copyFileSync, mkdirSync } from 'node:fs';
const map = 'public/vendor/maplibre';
mkdirSync(map, { recursive: true });
for (const f of ['maplibre-gl.mjs', 'maplibre-gl-worker.mjs', 'maplibre-gl.css']) copyFileSync(`node_modules/maplibre-gl/dist/${f}`, `${map}/${f}`);
copyFileSync('node_modules/maplibre-gl/LICENSE.txt', `${map}/LICENSE.txt`);
const font = 'public/vendor/fonts';
mkdirSync(font, { recursive: true });
for (const f of ['nunito-latin-wght-normal.woff2', 'nunito-latin-ext-wght-normal.woff2']) copyFileSync(`node_modules/@fontsource-variable/nunito/files/${f}`, `${font}/${f}`);
copyFileSync('node_modules/@fontsource-variable/nunito/LICENSE', `${font}/LICENSE-Nunito.txt`);
// Fraunces with the SOFT axis (Hearthside display face)
for (const f of ['fraunces-latin-soft-normal.woff2', 'fraunces-latin-soft-italic.woff2']) copyFileSync(`node_modules/@fontsource-variable/fraunces/files/${f}`, `${font}/${f}`);
copyFileSync('node_modules/@fontsource-variable/fraunces/LICENSE', `${font}/LICENSE-Fraunces.txt`);
console.log('Vendored MapLibre GL + Nunito into public/vendor');
