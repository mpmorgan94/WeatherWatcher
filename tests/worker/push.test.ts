import { afterEach, describe, expect, it, vi } from 'vitest';
import ece from 'http_ece';
import crypto from 'node:crypto';
import { b64urlDecode, b64urlEncode, encryptPayload, sendPush } from '../../src/push';
import { makeSubscriber, makeVapid } from '../helpers/fixtures';
import { mockFetch } from '../helpers/net';

afterEach(() => vi.unstubAllGlobals());

describe('base64url', () => {
  it('round-trips arbitrary bytes without padding or +/', () => {
    for (let n = 0; n < 70; n++) {
      const bytes = crypto.randomBytes(n);
      const s = b64urlEncode(bytes);
      expect(s).not.toMatch(/[+/=]/);
      expect(Buffer.from(b64urlDecode(s))).toEqual(bytes);
    }
  });
});

describe('aes128gcm encryption (RFC 8291)', () => {
  it('is decryptable by the reference http_ece implementation', async () => {
    const sub = makeSubscriber();
    const msg = JSON.stringify({ title: '❄️ Freeze Warning', body: 'Austin · Low near 25°F — cover plants, drip faucets.' });
    const enc = await encryptPayload(new TextEncoder().encode(msg), sub.p256dh, sub.authB64);
    const out = ece.decrypt(Buffer.from(enc), { version: 'aes128gcm', privateKey: sub.ecdh, authSecret: sub.auth });
    expect(out.toString()).toBe(msg);
  });

  it('writes a correct header: 16-byte salt, rs=4096, 65-byte sender key', async () => {
    const sub = makeSubscriber();
    const enc = await encryptPayload(new TextEncoder().encode('x'), sub.p256dh, sub.authB64);
    const view = new DataView(enc.buffer, enc.byteOffset);
    expect(view.getUint32(16)).toBe(4096);
    expect(enc[20]).toBe(65);
    expect(enc[21]).toBe(0x04); // uncompressed EC point
    expect(enc.length).toBe(86 + 1 + 1 + 16); // header + payload + delimiter + GCM tag
  });

  it('uses a fresh salt and key every time (no two ciphertexts alike)', async () => {
    const sub = makeSubscriber();
    const a = await encryptPayload(new TextEncoder().encode('same'), sub.p256dh, sub.authB64);
    const b = await encryptPayload(new TextEncoder().encode('same'), sub.p256dh, sub.authB64);
    expect(Buffer.from(a.slice(0, 16))).not.toEqual(Buffer.from(b.slice(0, 16)));
    expect(Buffer.from(a)).not.toEqual(Buffer.from(b));
  });

  it('rejects malformed subscription keys', async () => {
    await expect(encryptPayload(new Uint8Array([1]), 'AAAA', 'AAAA')).rejects.toThrow(/Invalid subscription keys/);
  });
});

describe('sendPush', () => {
  it('sends a VAPID-signed request whose JWT verifies against the public key', async () => {
    const vapid = await makeVapid();
    const sub = makeSubscriber();
    const calls = mockFetch([['push.example', () => new Response(null, { status: 201 })]]);
    const res = await sendPush({ endpoint: 'https://push.example/abc', p256dh: sub.p256dh, auth: sub.authB64 }, { title: 'Hi' },
      { publicKey: vapid.publicKey, privateJwk: vapid.privateJwk, subject: 'https://weather.example' }, { ttl: 120, urgency: 'high', topic: 'freeze/warning!' });
    expect(res).toMatchObject({ ok: true, status: 201, gone: false });
    const h = calls[0].init!.headers as Record<string, string>;
    expect(h['Content-Encoding']).toBe('aes128gcm');
    expect(h.TTL).toBe('120');
    expect(h.Urgency).toBe('high');
    expect(h.Topic).toBe('freezewarning'); // only URL-safe characters
    const [, t, k] = h.Authorization.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(vapid.publicKey);
    const [hd, pl, sig] = t.split('.');
    expect(JSON.parse(Buffer.from(hd, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    const claims = JSON.parse(Buffer.from(pl, 'base64url').toString());
    expect(claims.aud).toBe('https://push.example');
    expect(claims.sub).toBe('https://weather.example');
    expect(claims.exp - Date.now() / 1000).toBeGreaterThan(11 * 3600);
    expect(claims.exp - Date.now() / 1000).toBeLessThanOrEqual(12 * 3600 + 5);
    const ok = await crypto.webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vapid.cryptoPublic, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${hd}.${pl}`));
    expect(ok).toBe(true);
    // And the body decrypts for the subscriber.
    const body = Buffer.from(calls[0].init!.body as Uint8Array);
    expect(JSON.parse(ece.decrypt(body, { version: 'aes128gcm', privateKey: sub.ecdh, authSecret: sub.auth }).toString())).toEqual({ title: 'Hi' });
  });

  it.each([404, 410])('marks a %i response as a gone subscription', async (status) => {
    const vapid = await makeVapid();
    const sub = makeSubscriber();
    mockFetch([['push.example', () => new Response('expired', { status })]]);
    const res = await sendPush({ endpoint: 'https://push.example/x', p256dh: sub.p256dh, auth: sub.authB64 }, {}, { ...vapid, subject: 'mailto:x@example.com' });
    expect(res).toMatchObject({ ok: false, gone: true, status });
  });

  it('treats other failures as retryable, not gone', async () => {
    const vapid = await makeVapid();
    const sub = makeSubscriber();
    mockFetch([['push.example', () => new Response('rate limited', { status: 429 })]]);
    const res = await sendPush({ endpoint: 'https://push.example/x', p256dh: sub.p256dh, auth: sub.authB64 }, {}, { ...vapid, subject: 'mailto:x@example.com' });
    expect(res).toMatchObject({ ok: false, gone: false, status: 429, body: 'rate limited' });
  });

  it('defaults TTL to 6 hours and urgency to normal', async () => {
    const vapid = await makeVapid();
    const sub = makeSubscriber();
    const calls = mockFetch([['push.example', () => new Response(null, { status: 201 })]]);
    await sendPush({ endpoint: 'https://push.example/x', p256dh: sub.p256dh, auth: sub.authB64 }, {}, { ...vapid, subject: 'mailto:x@example.com' });
    const h = calls[0].init!.headers as Record<string, string>;
    expect(h.TTL).toBe(String(6 * 3600));
    expect(h.Urgency).toBe('normal');
  });
});

describe('VAPID token cache', () => {
  it('never reuses a token signed with a different key for the same push service', async () => {
    const sub = makeSubscriber();
    const calls = mockFetch([['push.example', () => new Response(null, { status: 201 })]]);
    const a = await makeVapid();
    const b = await makeVapid();
    const target = { endpoint: 'https://push.example/k', p256dh: sub.p256dh, auth: sub.authB64 };
    await sendPush(target, {}, { ...a, subject: 'mailto:x@example.com' });
    await sendPush(target, {}, { ...b, subject: 'mailto:x@example.com' });
    const tok = (i: number) => ((calls[i].init!.headers as Record<string, string>).Authorization.match(/t=([^,]+)/)![1]).split('.');
    const [hd, pl, sig] = tok(1);
    const ok = await crypto.webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, b.cryptoPublic, Buffer.from(sig, 'base64url'), new TextEncoder().encode(`${hd}.${pl}`));
    expect(ok).toBe(true);
  });
});
