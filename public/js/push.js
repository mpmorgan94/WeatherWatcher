import { config, syncDevice } from './api.js';
import { isIOS, isStandalone, iosVersion } from './platform.js';
import { deviceToken, local } from './state.js';

export function pushStatus() {
  const hasApis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIOS && !isStandalone()) return { ok: false, reason: 'ios-install', text: iosVersion() && iosVersion() < 16.4 ? 'Alerts need iOS 16.4 or newer.' : 'On iPhone, alerts work after you add the app to your Home Screen.' };
  if (!hasApis) return { ok: false, reason: 'unsupported', text: "This browser can't receive push alerts. Try Chrome, Edge, Safari or Samsung Internet." };
  if (Notification.permission === 'denied') return { ok: false, reason: 'denied', text: 'Notifications are blocked. Enable them for this app in your phone or browser settings, then come back.' };
  return { ok: true };
}

const b64ToBytes = (b64) => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};

export async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager?.getSubscription() ?? null;
}

export const pushEnabled = () => local.get('ww.push', false) && Notification?.permission === 'granted';

/** Must be called from a user tap (iOS requirement). */
export async function enablePush() {
  const st = pushStatus();
  if (!st.ok) throw new Error(st.text);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? pushStatus().text || 'Notifications were blocked.' : 'Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  const { vapidPublicKey } = await config();
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // Re-subscribe if the server key changed.
    const key = sub.options?.applicationServerKey;
    const same = key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') === vapidPublicKey;
    if (!same) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(vapidPublicKey) });
  await syncDevice({ subscription: sub.toJSON() });
  local.set('ww.push', true);
  await shareTokenWithSW();
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  await sub?.unsubscribe().catch(() => {});
  local.set('ww.push', false);
  await syncDevice({ subscription: null }).catch(() => {});
}

/** On launch: make sure the server has this device's current subscription. */
export async function refreshSubscription() {
  if (!local.get('ww.push', false) || Notification?.permission !== 'granted') return;
  const sub = await currentSubscription();
  if (!sub) { local.set('ww.push', false); return; }
  const last = local.get('ww.pushSync', 0);
  if (Date.now() - last < 6 * 3600_000 && local.get('ww.pushEndpoint') === sub.endpoint) return;
  await syncDevice({ subscription: sub.toJSON() });
  local.set('ww.pushSync', Date.now());
  local.set('ww.pushEndpoint', sub.endpoint);
  await shareTokenWithSW();
}

// The service worker needs the token to re-register if the browser rotates the subscription.
async function shareTokenWithSW() {
  try {
    const c = await caches.open('ww-meta');
    await c.put('/__ww_token', new Response(deviceToken()));
  } catch {}
}
