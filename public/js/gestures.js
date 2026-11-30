// Touch behavior: no page zoom (the map keeps its own pinch-zoom) + pull-to-refresh.

const inMap = (t) => t instanceof Element && !!t.closest('.maplibregl-map');

/** Block pinch-zoom and double-tap zoom everywhere except inside the map. */
export function disableZoom() {
  // iOS Safari fires proprietary gesture events for pinch; it ignores user-scalable=no in some modes.
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(ev, (e) => { if (!inMap(e.target)) e.preventDefault(); }, { passive: false });
  }
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 && !inMap(e.target)) e.preventDefault();
  }, { passive: false });
  // Trackpad / ctrl+wheel zoom on desktop.
  addEventListener('wheel', (e) => { if (e.ctrlKey && !inMap(e.target)) e.preventDefault(); }, { passive: false });
}

/** Pull down at the top of the dashboard to refresh. `onRefresh` should return a promise. */
export function initPullToRefresh(onRefresh, { canPull = () => true } = {}) {
  const ptr = document.getElementById('ptr');
  const text = ptr.querySelector('.ptr-text');
  const icon = ptr.querySelector('.ptr-icon');
  const app = document.getElementById('app');
  const TRIGGER = 72; // px of (dampened) pull needed
  const MAX = 120;
  let startY = null, startX = 0, dist = 0, pulling = false, busy = false, armed = false;

  let hideTimer;
  const set = (d, animate = false) => {
    dist = d;
    clearTimeout(hideTimer);
    if (d > 0) ptr.style.visibility = 'visible';
    else hideTimer = setTimeout(() => { if (!dist) ptr.style.visibility = 'hidden'; }, animate ? 400 : 0);
    const tr = animate ? 'transform .35s cubic-bezier(.2,.9,.25,1), opacity .25s' : 'none';
    ptr.style.transition = tr;
    app.style.transition = animate ? 'transform .35s cubic-bezier(.2,.9,.25,1)' : 'none';
    ptr.style.transform = `translate(-50%, ${d - 64}px)`;
    ptr.style.opacity = String(Math.min(1, d / 36));
    app.style.transform = d ? `translateY(${d}px)` : '';
    if (!busy) icon.style.transform = `rotate(${d * 3}deg) scale(${0.7 + Math.min(1, d / TRIGGER) * 0.3})`;
  };

  const sheetOpen = () => !!document.querySelector('.sheet.open');

  addEventListener('touchstart', (e) => {
    if (busy || e.touches.length !== 1 || scrollY > 2 || sheetOpen() || !canPull() || inMap(e.target)) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    pulling = false;
    armed = false;
  }, { passive: true });

  addEventListener('touchmove', (e) => {
    if (startY == null) return;
    if (e.touches.length !== 1) { cancel(); return; }
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    if (!pulling) {
      if (Math.abs(dx) > Math.abs(dy) || dy < -4) { startY = null; return; } // horizontal swipe (hourly strip) or scrolling up
      if (dy < 8) return;
      pulling = true;
    }
    if (e.cancelable) e.preventDefault(); // stop the browser's own bounce/refresh
    const d = Math.min(MAX, Math.max(0, dy - 8) * 0.5);
    set(d);
    const ready = d >= TRIGGER;
    if (ready !== armed) {
      armed = ready;
      ptr.classList.toggle('ready', ready);
      text.textContent = ready ? 'Let go to light it' : 'Pull to light the lantern';
      if (ready && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8);
    }
  }, { passive: false });

  const cancel = () => { startY = null; pulling = false; armed = false; ptr.classList.remove('ready'); set(0, true); };

  addEventListener('touchend', async () => {
    if (startY == null) return;
    startY = null;
    if (!pulling) return;
    pulling = false;
    if (!armed) { cancel(); return; }
    busy = true;
    ptr.classList.remove('ready');
    ptr.classList.add('loading');
    text.textContent = 'Lighting the lantern…';
    icon.style.transform = '';
    set(TRIGGER, true);
    const t0 = Date.now();
    try { await onRefresh(); } catch {}
    await new Promise((r) => setTimeout(r, Math.max(0, 700 - (Date.now() - t0)))); // let the spinner be seen
    ptr.classList.remove('loading');
    ptr.classList.add('done');
    text.textContent = 'All up to date';
    await new Promise((r) => setTimeout(r, 450));
    set(0, true);
    setTimeout(() => { ptr.classList.remove('done'); text.textContent = 'Pull to light the lantern'; busy = false; }, 380);
  });
  addEventListener('touchcancel', () => { if (startY != null && !busy) cancel(); });
}
