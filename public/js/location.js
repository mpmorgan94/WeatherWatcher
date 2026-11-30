// Location picker: search, "use my location", and a themed map (MapLibre + OpenFreeMap, free & keyless).
import { reverse, searchPlaces } from './api.js';
import { esc, flag } from './format.js';
import { settings } from './state.js';
import { openSheet, switchHtml, toast } from './ui.js';

const DEFAULT = { lat: 30.2672, lon: -97.7431, name: 'Austin', region: 'Texas', cc: 'US' };
let maplibre = null;

export async function loadMapLib() {
  if (maplibre) return maplibre;
  if (!document.getElementById('maplibre-css')) {
    const l = document.createElement('link');
    l.id = 'maplibre-css';
    l.rel = 'stylesheet';
    l.href = '/vendor/maplibre/maplibre-gl.css';
    document.head.append(l);
  }
  const url = '/vendor/maplibre/maplibre-gl.mjs';
  maplibre = await import(/* @vite-ignore */ url);
  return maplibre;
}

export function getPosition(opts = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location isn’t available on this device.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: +p.coords.latitude.toFixed(4), lon: +p.coords.longitude.toFixed(4), acc: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Location permission was denied. You can allow it in your browser or phone settings.' : 'Couldn’t get your location. Try again or search instead.')),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60_000, ...opts },
    );
  });
}

const PIN = `<svg class="map-pin" viewBox="0 0 44 54"><defs><linearGradient id="pin-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd59a"/><stop offset="1" stop-color="#ff9f6b"/></linearGradient></defs>
  <path d="M22 52s-17-15-17-29a17 17 0 0 1 34 0c0 14-17 29-17 29Z" fill="url(#pin-g)" stroke="#fff" stroke-width="2.5"/>
  <circle cx="22" cy="22" r="7" fill="#fff"/></svg>`;

export function openLocationSheet({ onDone, viewingHere = null, onShowHome = null } = {}) {
  const s = settings.get();
  let picked = s.home ? { ...s.home } : null;
  let map, marker, searchTimer, reverseSeq = 0;
  const isLight = document.documentElement.dataset.mood === 'linen';

  const sheet = openSheet({
    title: viewingHere ? 'Home place' : 'Your location',
    html: `
      ${viewingHere ? `<div class="note boxed" style="display:flex;align-items:center;gap:12px;margin-bottom:12px"><span style="flex:1">You’re looking at weather <b>near you</b> in <b>${esc(viewingHere.name || 'your current spot')}</b>. Below is your fixed home place${s.home?.name ? ` (<b>${esc(s.home.name)}</b>)` : ''}.</span>${onShowHome ? `<button class="btn btn-ghost btn-small" id="loc-show-home">Show ${esc(s.home?.name || 'home')}</button>` : ''}</div>` : ''}
      <div class="search-wrap">
        <input class="input" id="loc-q" type="search" placeholder="Search a city — e.g. Austin, Monterrey" autocomplete="off" enterkeyhint="search">
      </div>
      <div class="results" id="loc-results"></div>
      <button class="btn btn-ghost" id="loc-gps" style="width:100%;margin-top:10px">📍 Use my current location</button>
      <div class="map-wrap" id="map-wrap"><div class="map-hint">Tap the map or drag the pin</div><div id="map"></div></div>
      <div class="selected-place" id="loc-selected"></div>
      <button class="btn btn-primary" id="loc-save" style="width:100%;margin-top:14px" ${picked ? '' : 'disabled'}>Save location</button>

      <div class="sheet-section"><div class="card"><div class="row">
        <span class="emoji">🧭</span>
        <div class="grow"><div class="label">Also alert me where I am</div><div class="hint">Uses your phone’s location whenever you open the app, so you’re covered while traveling. Turn off to keep one fixed place.</div></div>
        ${switchHtml('loc-track', s.track, 'Also alert me where I am')}
      </div></div></div>`,
    onClose: () => map?.remove(),
  });
  const $ = (sel) => sheet.el.querySelector(sel);
  $('#loc-show-home')?.addEventListener('click', () => { sheet.close(); onShowHome?.(); });

  const renderSelected = () => {
    $('#loc-selected').innerHTML = picked
      ? `<span style="font-size:24px">${flag(picked.cc)}</span><div class="grow"><div style="font-weight:900;font-size:17px">${esc(picked.name || 'Dropped pin')}</div><div class="note">${esc([picked.region, picked.country].filter(Boolean).join(', ') || `${picked.lat.toFixed(3)}, ${picked.lon.toFixed(3)}`)}</div></div>`
      : '<p class="note">Search, use your location, or tap the map to choose a place.</p>';
    $('#loc-save').disabled = !picked;
  };

  const placeMarker = (lat, lon, fly = true) => {
    if (!map) return;
    if (!marker) {
      const el = document.createElement('div');
      el.innerHTML = PIN;
      marker = new maplibre.Marker({ element: el.firstElementChild, anchor: 'bottom', draggable: true }).setLngLat([lon, lat]).addTo(map);
      marker.on('dragend', () => { const ll = marker.getLngLat(); pickPoint(ll.lat, ll.lng, false); });
    } else marker.setLngLat([lon, lat]);
    if (fly) map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 9.5), speed: 1.4 });
  };

  const pickPoint = async (lat, lon, fly = true, known = null) => {
    lat = +lat.toFixed(4); lon = +lon.toFixed(4);
    picked = known ? { ...known, lat, lon } : { lat, lon, name: 'Finding place…' };
    placeMarker(lat, lon, fly);
    renderSelected();
    if (known) return;
    const seq = ++reverseSeq;
    try {
      const r = await reverse(lat, lon);
      if (seq !== reverseSeq) return;
      picked = { lat, lon, name: r.name, region: r.region, country: r.country, cc: r.cc };
    } catch {
      if (seq === reverseSeq) picked = { lat, lon, name: 'Dropped pin' };
    }
    renderSelected();
  };

  // Search
  $('#loc-q').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (q.length < 2) { $('#loc-results').innerHTML = ''; return; }
    searchTimer = setTimeout(async () => {
      try {
        const res = await searchPlaces(q);
        $('#loc-results').innerHTML = res.length
          ? res.map((r, i) => `<button class="result" data-i="${i}"><span class="flag">${flag(r.cc)}</span><span><b>${esc(r.name)}</b><small>${esc([r.region, r.country].filter(Boolean).join(', '))}</small></span></button>`).join('')
          : '<p class="note" style="padding:8px 4px">No places found. Try a nearby city.</p>';
        $('#loc-results').querySelectorAll('.result').forEach((b) => b.addEventListener('click', () => {
          const r = res[+b.dataset.i];
          $('#loc-results').innerHTML = '';
          $('#loc-q').value = '';
          $('#loc-q').blur();
          pickPoint(r.lat, r.lon, true, r);
        }));
      } catch { $('#loc-results').innerHTML = '<p class="note" style="padding:8px 4px">Search is unavailable right now.</p>'; }
    }, 280);
  });

  $('#loc-gps').addEventListener('click', async () => {
    const btn = $('#loc-gps');
    btn.disabled = true;
    btn.textContent = 'Finding you…';
    try {
      const p = await getPosition({ maximumAge: 60_000 });
      await pickPoint(p.lat, p.lon);
    } catch (e) { toast(e.message, 4000); }
    btn.disabled = false;
    btn.textContent = '📍 Use my current location';
  });

  $('#loc-track').addEventListener('change', async (e) => {
    if (e.target.checked) {
      try { await getPosition(); } catch (err) { e.target.checked = false; toast(err.message, 4000); return; }
    }
    settings.set({ track: e.target.checked });
    toast(e.target.checked ? 'Following your location 🧭' : 'Using your fixed location only');
  });

  $('#loc-save').addEventListener('click', () => {
    if (!picked || picked.name === 'Finding place…') return;
    settings.set({ home: { lat: picked.lat, lon: picked.lon, name: picked.name, region: picked.region, country: picked.country, cc: picked.cc }, view: 'home' });
    sheet.close();
    toast(`Location set to ${picked.name} ✨`);
    onDone?.();
  });

  renderSelected();

  // Map (lazy)
  loadMapLib().then((ml) => {
    if (!sheet.el.isConnected) return;
    const start = picked || DEFAULT;
    map = new ml.Map({
      container: $('#map'),
      style: `https://tiles.openfreemap.org/styles/${isLight ? 'positron' : 'fiord'}`,
      center: [start.lon, start.lat],
      zoom: picked ? 9.5 : 4,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    map.on('click', (e) => pickPoint(e.lngLat.lat, e.lngLat.lng, false));
    map.on('load', () => { if (picked) placeMarker(picked.lat, picked.lon, false); });
  }).catch(() => { $('#map-wrap').innerHTML = '<p class="note" style="padding:16px">The map couldn’t load. You can still search above.</p>'; });

  return sheet;
}
