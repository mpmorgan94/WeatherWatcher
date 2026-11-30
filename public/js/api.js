import { homeUnit, unit } from './format.js';
import { deviceToken, local, settings } from './state.js';

async function req(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, data });
  return data;
}

const placeKey = (p) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

export function cachedWeather(place) {
  return place ? local.get(`ww.wx.${placeKey(place)}`) : null;
}

export async function fetchWeather(place) {
  const s = settings.get();
  const q = new URLSearchParams({ lat: place.lat, lon: place.lon, unit: unit(), fz: s.prefs.freezeF });
  if (place.name) q.set('name', place.name);
  if (place.cc) q.set('cc', place.cc);
  const data = await req(`/api/weather?${q}`);
  data.fetchedAt = Date.now();
  local.set(`ww.wx.${placeKey(place)}`, data);
  return data;
}

export const searchPlaces = (q) => req(`/api/geocode?q=${encodeURIComponent(q)}`);
export const reverse = (lat, lon) => req(`/api/reverse?lat=${lat}&lon=${lon}`);
export const config = () => req('/api/config');

/** Push the device's settings/locations to the server (only used once notifications are on). */
export function syncDevice(extra = {}) {
  const s = settings.get();
  const body = {
    token: deviceToken(),
    prefs: { ...s.prefs, unit: homeUnit() },
    home: s.home ? { lat: s.home.lat, lon: s.home.lon, name: s.home.name, cc: s.home.cc } : null,
    track: s.track,
    ...extra,
  };
  return req('/api/device', { method: 'POST', body: JSON.stringify(body) });
}

export const deleteDevice = () => req('/api/device', { method: 'DELETE', body: JSON.stringify({ token: deviceToken() }) });
export const testPush = () => req('/api/test', { method: 'POST', body: JSON.stringify({ token: deviceToken() }) });
