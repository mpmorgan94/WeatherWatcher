// Bottom sheets + toast.
import { esc } from './format.js';

const root = () => document.getElementById('sheet-root');
const stack = [];

export function openSheet({ title, html, onMount, onClose, className = '' }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  const el = document.createElement('section');
  el.className = `sheet ${className}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', title);
  el.innerHTML = `<div class="sheet-grip"></div>
    <div class="sheet-head"><h2>${esc(title)}</h2>
      <button class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" class="ico"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button></div>
    <div class="sheet-body">${html}</div>`;
  root().append(backdrop, el);
  requestAnimationFrame(() => { backdrop.classList.add('open'); el.classList.add('open'); });

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    backdrop.classList.remove('open');
    el.classList.remove('open');
    stack.splice(stack.indexOf(api), 1);
    onClose?.();
    setTimeout(() => { backdrop.remove(); el.remove(); }, 450);
  };
  backdrop.addEventListener('click', close);
  el.querySelector('[data-close]').addEventListener('click', close);

  // Drag the grip/header down to dismiss.
  let startY = null, dy = 0;
  const head = el.querySelector('.sheet-head');
  const grip = el.querySelector('.sheet-grip');
  for (const h of [head, grip]) {
    h.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; el.style.transition = 'none'; }, { passive: true });
  }
  el.addEventListener('touchmove', (e) => { if (startY == null) return; dy = Math.max(0, e.touches[0].clientY - startY); el.style.transform = `translateY(${dy}px)`; }, { passive: true });
  el.addEventListener('touchend', () => {
    if (startY == null) return;
    el.style.transition = ''; el.style.transform = '';
    if (dy > 110) close();
    startY = null; dy = 0;
  });

  const api = { el, close, body: el.querySelector('.sheet-body') };
  stack.push(api);
  onMount?.(api);
  return api;
}

export const closeAllSheets = () => [...stack].forEach((s) => s.close());

addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close(); });

let toastTimer;
export function toast(msg, ms = 2800) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export const switchHtml = (id, checked, label = '') =>
  `<label class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''} aria-label="${esc(label)}"><span></span></label>`;
