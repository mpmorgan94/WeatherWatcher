import type { Env } from './types';

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export const userAgent = (env: Env) =>
  `WeatherWatcher-PWA/1.0 (self-hosted weather alerts${env.CONTACT ? `; ${env.CONTACT}` : ''})`;

export async function fetchJson<T = any>(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} for ${url}`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

/** D1-backed TTL cache. */
export async function cached<T>(env: Env, key: string, ttlSec: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  try {
    const row = await env.DB.prepare('SELECT value, expires_at FROM cache WHERE key = ?').bind(key).first<{ value: string; expires_at: number }>();
    if (row && row.expires_at > now) return JSON.parse(row.value) as T;
  } catch {
    /* cache miss on error */
  }
  const value = await load();
  try {
    await env.DB.prepare('INSERT OR REPLACE INTO cache (key, value, expires_at) VALUES (?, ?, ?)')
      .bind(key, JSON.stringify(value), now + ttlSec * 1000)
      .run();
  } catch {
    /* non-fatal */
  }
  return value;
}

export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
export const locKey = (lat: number, lon: number) => `${round(lat, 2).toFixed(2)},${round(lon, 2).toFixed(2)}`;

export const fToC = (f: number) => ((f - 32) * 5) / 9;
export const cToF = (c: number) => (c * 9) / 5 + 32;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Local wall-clock parts for an instant in a time zone. */
export function localParts(t: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), weekday: p.weekday as string };
}

export function formatLocalTime(t: number, tz: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric' }).format(new Date(t));
}

export function formatLocalDay(t: number, tz: string, now = Date.now()) {
  const a = localParts(t, tz).date;
  const b = localParts(now, tz).date;
  const c = localParts(now + 86400000, tz).date;
  if (a === b) return 'today';
  if (a === c) return 'tomorrow';
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(new Date(t));
}

export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
