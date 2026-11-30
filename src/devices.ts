import { DEFAULT_PREFS, type Category, type Env, type Place, type Prefs } from './types';
import { sha256Hex } from './util';
import { resolvePlace } from './weather';

export interface DeviceRow {
  id: string;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  prefs: string;
  home: string | null;
  current: string | null;
  current_at: number | null;
  track: number;
}

export async function deviceId(token: unknown): Promise<string | null> {
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
  return sha256Hex(`ww-device:${token}`);
}

const CATS: Category[] = ['freeze', 'winter', 'severe', 'flood', 'heat', 'wind', 'tropical', 'other'];

export function sanitizePrefs(input: any): Prefs {
  const p: Prefs = structuredClone(DEFAULT_PREFS);
  if (!input || typeof input !== 'object') return p;
  if (input.unit === 'C' || input.unit === 'F') p.unit = input.unit;
  if (input.notify && typeof input.notify === 'object') for (const c of CATS) if (typeof input.notify[c] === 'boolean') p.notify[c] = input.notify[c];
  const fz = Number(input.freezeF);
  if (Number.isFinite(fz) && fz >= 10 && fz <= 40) p.freezeF = fz;
  if (typeof input.freezeForecast === 'boolean') p.freezeForecast = input.freezeForecast;
  if (input.quiet && typeof input.quiet === 'object') {
    p.quiet.enabled = !!input.quiet.enabled;
    const s = Number(input.quiet.start), e = Number(input.quiet.end);
    if (Number.isInteger(s) && s >= 0 && s < 24) p.quiet.start = s;
    if (Number.isInteger(e) && e >= 0 && e < 24) p.quiet.end = e;
  }
  return p;
}

export function sanitizePlace(input: any): Place | null {
  if (!input || typeof input !== 'object') return null;
  // A missing value must not silently become 0 (that's a real place: the Gulf of Guinea).
  const missing = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
  if (missing(input.lat) || missing(input.lon)) return null;
  const lat = Number(input.lat), lon = Number(input.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const str = (v: any, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined);
  return { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, name: str(input.name, 80), cc: str(input.cc, 2)?.toUpperCase() };
}

function sanitizeSub(input: any) {
  if (input === null) return null;
  if (!input || typeof input !== 'object') return undefined;
  const endpoint = input.endpoint;
  const p256dh = input.keys?.p256dh;
  const auth = input.keys?.auth;
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://') || endpoint.length > 1024) return undefined;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) return undefined;
  return { endpoint, p256dh, auth };
}

/** Create or merge-update a device. Only provided fields change. */
export async function upsertDevice(env: Env, body: any) {
  const id = await deviceId(body?.token);
  if (!id) throw new Response('Invalid token', { status: 400 });
  const now = Date.now();
  const existing = await env.DB.prepare('SELECT * FROM devices WHERE id = ?').bind(id).first<DeviceRow>();

  const sub = sanitizeSub(body.subscription);
  const prefs = body.prefs !== undefined ? sanitizePrefs(body.prefs) : existing ? sanitizePrefs(JSON.parse(existing.prefs)) : DEFAULT_PREFS;

  let home: Place | null = existing?.home ? JSON.parse(existing.home) : null;
  if (body.home === null) home = null;
  else if (body.home !== undefined) {
    const p = sanitizePlace(body.home);
    if (p) home = await resolvePlace(env, p);
  }

  let current: Place | null = existing?.current ? JSON.parse(existing.current) : null;
  let currentAt = existing?.current_at ?? null;
  if (body.current === null) {
    current = null;
    currentAt = null;
  } else if (body.current !== undefined) {
    const p = sanitizePlace(body.current);
    if (p) {
      current = await resolvePlace(env, p);
      currentAt = now;
    }
  }
  const track = body.track !== undefined ? (body.track ? 1 : 0) : existing?.track ?? 0;

  const endpoint = sub === undefined ? existing?.endpoint ?? null : sub?.endpoint ?? null;
  const p256dh = sub === undefined ? existing?.p256dh ?? null : sub?.p256dh ?? null;
  const auth = sub === undefined ? existing?.auth ?? null : sub?.auth ?? null;

  // If this push endpoint was registered under an older token, retire that row.
  if (endpoint) await env.DB.prepare('DELETE FROM devices WHERE endpoint = ? AND id != ?').bind(endpoint, id).run();

  await env.DB.prepare(
    `INSERT INTO devices (id, endpoint, p256dh, auth, prefs, home, current, current_at, track, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
     ON CONFLICT(id) DO UPDATE SET endpoint=?2, p256dh=?3, auth=?4, prefs=?5, home=?6, current=?7, current_at=?8, track=?9, updated_at=?10`,
  )
    .bind(id, endpoint, p256dh, auth, JSON.stringify(prefs), home ? JSON.stringify(home) : null, current ? JSON.stringify(current) : null, currentAt, track, now)
    .run();

  return { id, push: !!endpoint, prefs, home, current, track: !!track };
}

export async function getDevice(env: Env, token: unknown): Promise<DeviceRow | null> {
  const id = await deviceId(token);
  if (!id) return null;
  return env.DB.prepare('SELECT * FROM devices WHERE id = ?').bind(id).first<DeviceRow>();
}

export async function deleteDevice(env: Env, token: unknown) {
  const id = await deviceId(token);
  if (!id) return;
  await env.DB.batch([env.DB.prepare('DELETE FROM devices WHERE id = ?').bind(id), env.DB.prepare('DELETE FROM sent WHERE device_id = ?').bind(id)]);
}
