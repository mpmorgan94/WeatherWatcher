// Generates a VAPID key pair for Web Push.
//   node scripts/generate-vapid.mjs            -> prints keys
//   node scripts/generate-vapid.mjs --dev-vars -> also writes .dev.vars for local `wrangler dev`
// The private key is a secret: store it with `wrangler secret put VAPID_PRIVATE_JWK`.
import { webcrypto as crypto } from 'node:crypto';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
const raw = await crypto.subtle.exportKey('raw', kp.publicKey);
const publicKey = b64url(raw);
const privateJwk = JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });

console.log('VAPID_PUBLIC_KEY (put in wrangler.jsonc "vars"):\n' + publicKey + '\n');
console.log('VAPID_PRIVATE_JWK (secret — `wrangler secret put VAPID_PRIVATE_JWK`):\n' + privateJwk + '\n');

if (process.argv.includes('--dev-vars')) {
  let existing = existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : '';
  existing = existing.split(/\r?\n/).filter((l) => l && !l.startsWith('VAPID_PRIVATE_JWK=')).join('\n');
  writeFileSync('.dev.vars', (existing ? existing + '\n' : '') + `VAPID_PRIVATE_JWK=${privateJwk}\n`);
  console.log('Wrote VAPID_PRIVATE_JWK to .dev.vars');
}
if (process.argv.includes('--json')) {
  writeFileSync('vapid-keys.json', JSON.stringify({ publicKey, privateJwk }, null, 2));
  console.log('Wrote vapid-keys.json (gitignored)');
}
