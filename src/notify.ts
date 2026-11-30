// The alert loop. A Cron Trigger fires every minute (Workers don't sleep — cron simply invokes
// this handler on schedule). Official alerts are checked every run, so an NWS Freeze Warning
// reaches phones within ~1–2 minutes of issuance. Forecast-based checks run every 15 minutes.
import type { DeviceRow } from './devices';
import { sendPush } from './push';
import type { Alert, Category, Env, Place, Prefs } from './types';
import { DEFAULT_PREFS } from './types';
import { fToC, haversineKm, localParts, locKey } from './util';
import { forecastAlerts, getWeather, officialAlerts } from './weather';

const EMOJI: Record<Category, string> = {
  freeze: '❄️', winter: '🌨️', severe: '⛈️', flood: '🌊', heat: '🔥', wind: '💨', tropical: '🌀', other: '⚠️',
};

interface Target {
  device: DeviceRow;
  prefs: Prefs;
  places: { role: 'home' | 'current'; place: Place }[];
}

export function buildPayload(a: Alert, place: Place, role: 'home' | 'current') {
  const where = role === 'current' ? 'Near you' : place.name || 'Home';
  return {
    title: `${EMOJI[a.category]} ${a.event}`,
    body: `${where} · ${a.summary}`.slice(0, 300),
    tag: a.id.slice(0, 120),
    url: `/?alert=${encodeURIComponent(a.id)}&lat=${place.lat}&lon=${place.lon}`,
    category: a.category,
    severity: a.severity,
    warning: a.warning,
    ts: Date.now(),
  };
}

function inQuietHours(prefs: Prefs, tz: string | undefined, now: number) {
  if (!prefs.quiet.enabled || !tz) return false;
  const h = localParts(now, tz).hour;
  const { start, end } = prefs.quiet;
  return start <= end ? h >= start && h < end : h >= start || h < end;
}

/** Forecast-based heads-ups only go out at sensible hours, unless the hazard is close. */
function forecastSendWindowOk(a: Alert, tz: string, now: number) {
  if (a.source !== 'forecast') return true;
  const h = localParts(now, tz).hour;
  const soon = a.onset !== undefined && a.onset - now <= 8 * 3600_000;
  return soon || (h >= 7 && h < 21);
}

export async function runAlertCycle(env: Env, scheduledTime = Date.now(), opts: { forceForecast?: boolean } = {}) {
  const now = scheduledTime;
  const minute = new Date(now).getUTCMinutes();
  const doForecast = opts.forceForecast || minute % 15 === 0;
  const doNhc = minute % 5 === 0;

  const { results } = await env.DB.prepare('SELECT * FROM devices WHERE endpoint IS NOT NULL').all<DeviceRow>();
  if (!results?.length) return { devices: 0, sent: 0 };

  // Who wants what, where.
  const targets: Target[] = results.map((d) => {
    const prefs: Prefs = { ...DEFAULT_PREFS, ...JSON.parse(d.prefs || '{}') };
    const places: Target['places'] = [];
    const home: Place | null = d.home ? JSON.parse(d.home) : null;
    const cur: Place | null = d.current ? JSON.parse(d.current) : null;
    if (home) places.push({ role: 'home', place: home });
    const fresh = d.current_at && now - d.current_at < 7 * 86400_000;
    if (d.track && cur && fresh && (!home || haversineKm(home.lat, home.lon, cur.lat, cur.lon) > 8)) places.push({ role: 'current', place: cur });
    return { device: d, prefs, places };
  });

  // Query each unique place once.
  const unique = new Map<string, Place>();
  for (const t of targets) for (const { place } of t.places) unique.set(locKey(place.lat, place.lon), place);

  const official = new Map<string, Alert[]>();
  const weather = new Map<string, Awaited<ReturnType<typeof getWeather>>>();
  await Promise.all(
    [...unique].map(async ([key, place]) => {
      if (place.us || doNhc) {
        try {
          official.set(key, await officialAlerts(env, place));
        } catch (e) {
          console.warn('alerts failed', key, String(e));
        }
      }
      if (doForecast) {
        try {
          weather.set(key, await getWeather(env, place));
        } catch (e) {
          console.warn('forecast failed', key, String(e));
        }
      }
    }),
  );

  // Fan out to devices.
  let sent = 0;
  const vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateJwk: env.VAPID_PRIVATE_JWK, subject: env.VAPID_SUBJECT };
  const writes: D1PreparedStatement[] = [];

  await Promise.all(
    targets.map(async (t) => {
      const { results: sentRows } = await env.DB.prepare('SELECT key FROM sent WHERE device_id = ?').bind(t.device.id).all<{ key: string }>();
      const already = new Set((sentRows ?? []).map((r) => r.key));
      const queue: { a: Alert; place: Place; role: 'home' | 'current' }[] = [];

      for (const { role, place } of t.places) {
        const key = locKey(place.lat, place.lon);
        const off = official.get(key) ?? [];
        const candidates: Alert[] = [...off];
        const w = weather.get(key);
        // In the US the forecast freeze heads-up is optional (NWS is primary); elsewhere it's the only freeze source.
        if (w && (t.prefs.freezeForecast !== false || !place.us)) {
          // Never double up: skip our forecast alert when an official one of the same kind is active.
          const officialCats = new Set(off.map((a) => a.category));
          candidates.push(...forecastAlerts(w, place, { thresholdC: fToC(t.prefs.freezeF), unit: t.prefs.unit }).filter((a) => !officialCats.has(a.category)));
        }
        const tz = w?.tz ?? place.tz;

        for (const a of candidates) {
          if (already.has(a.id)) continue;
          // A hard-freeze push already covers this night; don't follow it with a milder one.
          if (a.id.startsWith('fz:')) {
            const [, k, night] = a.id.split(':');
            if (already.has(`hfz:${k}:${night}`)) continue;
          }
          if (!t.prefs.notify[a.category]) continue;
          if (a.category === 'other' && !a.warning && a.severity !== 'extreme' && a.severity !== 'severe') continue;
          // An update to something we already delivered: remember it silently so the chain stays deduped.
          if (a.update && a.refs?.some((r) => already.has(r))) {
            already.add(a.id);
            writes.push(env.DB.prepare('INSERT OR IGNORE INTO sent (device_id, key, sent_at) VALUES (?, ?, ?)').bind(t.device.id, a.id, now));
            continue;
          }
          if (!a.warning && inQuietHours(t.prefs, tz, now)) continue; // retried next cycle
          if (tz && !forecastSendWindowOk(a, tz, now)) continue;
          // The same NWS alert can cover home + current; send once.
          already.add(a.id);
          queue.push({ a, place, role });
        }
      }

      for (const { a, place, role } of queue.slice(0, 4)) {
        try {
          const ttl = a.ends ? Math.max(3600, Math.min(86400, Math.round((a.ends - now) / 1000))) : 6 * 3600;
          const res = await sendPush(
            { endpoint: t.device.endpoint!, p256dh: t.device.p256dh!, auth: t.device.auth! },
            buildPayload(a, place, role),
            vapid,
            { ttl, urgency: a.warning || a.category === 'freeze' ? 'high' : 'normal' },
          );
          if (res.ok) {
            sent++;
            writes.push(env.DB.prepare('INSERT OR IGNORE INTO sent (device_id, key, sent_at) VALUES (?, ?, ?)').bind(t.device.id, a.id, now));
          } else if (res.gone) {
            writes.push(env.DB.prepare('UPDATE devices SET endpoint = NULL, p256dh = NULL, auth = NULL WHERE id = ?').bind(t.device.id));
            break;
          } else {
            console.warn('push failed', res.status, res.body);
          }
        } catch (e) {
          console.warn('push error', String(e));
        }
      }
    }),
  );

  if (writes.length) await env.DB.batch(writes);

  // Daily housekeeping.
  const d = new Date(now);
  if (d.getUTCHours() === 10 && minute === 7) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sent WHERE sent_at < ?').bind(now - 21 * 86400_000),
      env.DB.prepare('DELETE FROM cache WHERE expires_at < ?').bind(now),
    ]);
  }
  return { devices: targets.length, places: unique.size, sent };
}
