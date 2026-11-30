// Web Push for Cloudflare Workers using only WebCrypto.
// Implements VAPID (RFC 8292) + message encryption "aes128gcm" (RFC 8291 / RFC 8188).

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string; // base64url, 65-byte uncompressed P-256 point
  auth: string; // base64url, 16 bytes
}

export interface PushOptions {
  ttl?: number; // seconds the push service should hold the message if the device is offline
  urgency?: 'very-low' | 'low' | 'normal' | 'high';
  topic?: string; // replaces an undelivered message with the same topic
}

export interface PushResult {
  ok: boolean;
  status: number;
  gone: boolean; // subscription expired / unsubscribed -> delete it
  body?: string;
}

const enc = new TextEncoder();

export function b64urlEncode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---- VAPID -------------------------------------------------------------

let signingKey: CryptoKey | null = null;
let signingKeySource = '';
const jwtCache = new Map<string, { token: string; exp: number }>();

async function getSigningKey(privateJwk: string): Promise<CryptoKey> {
  if (signingKey && signingKeySource === privateJwk) return signingKey;
  const jwk = JSON.parse(privateJwk) as JsonWebKey;
  signingKey = await crypto.subtle.importKey('jwk', { ...jwk, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  signingKeySource = privateJwk;
  return signingKey;
}

async function vapidToken(audience: string, subject: string, privateJwk: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const cacheKey = `${privateJwk.length}:${privateJwk.slice(-24)}|${audience}|${subject}`;
  const cached = jwtCache.get(cacheKey);
  if (cached && cached.exp - now > 3600) return cached.token;
  const exp = now + 12 * 3600;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64urlEncode(enc.encode(JSON.stringify({ aud: audience, exp, sub: subject })));
  const unsigned = `${header}.${payload}`;
  const key = await getSigningKey(privateJwk);
  // WebCrypto ECDSA returns the raw r||s (IEEE P1363) signature, exactly what JWS ES256 needs.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  const token = `${unsigned}.${b64urlEncode(sig)}`;
  jwtCache.set(cacheKey, { token, exp });
  return token;
}

// ---- Encryption (aes128gcm) ---------------------------------------------

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

export async function encryptPayload(payload: Uint8Array, p256dh: string, authSecret: string): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(p256dh);
  const auth = b64urlDecode(authSecret);
  if (uaPublic.length !== 65 || auth.length < 16) throw new Error('Invalid subscription keys');

  // Ephemeral application-server key pair
  const asKeys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', asKeys.publicKey)) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as any, asKeys.privateKey, 256),
  );

  // RFC 8291 §3.4
  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(auth, ecdhSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // Single record: plaintext || 0x02 (last-record delimiter)
  const padded = concat(payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, padded));

  // Header: salt(16) | rs(uint32 BE) | idlen(1) | keyid(asPublic)
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

export async function sendPush(
  sub: PushSubscriptionKeys,
  data: unknown,
  vapid: { publicKey: string; privateJwk: string; subject: string },
  opts: PushOptions = {},
): Promise<PushResult> {
  const url = new URL(sub.endpoint);
  const body = await encryptPayload(enc.encode(JSON.stringify(data)), sub.p256dh, sub.auth);
  const jwt = await vapidToken(url.origin, vapid.subject, vapid.privateJwk);
  const headers: Record<string, string> = {
    Authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttl ?? 6 * 3600),
    Urgency: opts.urgency ?? 'normal',
  };
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);

  const res = await fetch(sub.endpoint, { method: 'POST', headers, body });
  const gone = res.status === 404 || res.status === 410;
  let text: string | undefined;
  if (!res.ok) text = (await res.text().catch(() => '')).slice(0, 300);
  return { ok: res.ok, status: res.status, gone, body: text };
}
