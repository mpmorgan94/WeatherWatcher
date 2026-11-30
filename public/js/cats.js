// Hearthside cat companions: Pepper (sill), Biscuit (clothesline), Mochi (quilt), Smudge (notebook + yarn).
// Pure SVG + CSS animation. Decorative to screen readers, but tappable to pet.
import { settings } from './state.js';

const INK = '#221e2b';
const SCARF = '#ec8a62';

export const catsOn = () => settings.get().cats !== false;

const tail = (w = 7) => `<g class="cat-swish" style="transform-origin:46px 74px"><path d="M46 74 C 58 80, 58 94, 50 106" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round"/></g>`;
const back = `<path d="M14 78 C 10 56, 18 38, 35 36 C 52 38, 60 56, 56 78 Z" fill="${INK}"/><path d="M22 48 C 26 42, 31 40, 35 40" stroke="#3a3446" stroke-width="2" fill="none" stroke-linecap="round"/>`;

/** Pepper's pose for the current mood (or alert during an official warning). */
function pepperSvg(pose) {
  const wrap = (vb, w, h, inner, label) => `<svg class="cat cat-pepper cat-pose-${pose}" width="${w}" height="${h}" viewBox="${vb}" role="img" aria-label="${label}" data-cat="Pepper">${inner}</svg>`;
  switch (pose) {
    case 'scarf':
      return wrap('0 0 70 110', 70, 110, `${tail(8)}
        <path d="M12 78 C 8 54, 17 37, 35 35 C 53 37, 62 54, 58 78 Z" fill="${INK}"/>
        <circle cx="35" cy="26" r="15" fill="${INK}"/>
        <g class="cat-twitch" style="transform-origin:26px 17px"><path d="M22 19 L21 4 L32 13 Z" fill="${INK}"/></g><path d="M48 19 L49 4 L38 13 Z" fill="${INK}"/>
        <path d="M18 39 Q35 47 52 39 L53 46 Q35 54 17 46 Z" fill="${SCARF}"/>
        <path d="M24 42 l1.5 6 M32 44 l1 6 M40 44 l-1 6 M47 42 l-1.5 6" stroke="#f5ecdc" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M40 47 l3 17 l6 -1 l-3 -16 Z" fill="${SCARF}"/>`, 'Pepper the cat in a knitted scarf, watching the snow');
    case 'paw':
      return wrap('0 0 70 110', 70, 110, `${tail()}
        <g class="cat-tap" style="transform-origin:48px 50px"><path d="M48 50 C 56 42, 58 30, 56 18" stroke="${INK}" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="56" cy="16" r="4.6" fill="${INK}"/></g>
        ${back}<circle cx="35" cy="26" r="15" fill="${INK}"/>
        <path d="M22 19 L21 4 L32 13 Z M48 19 L49 4 L38 13 Z" fill="${INK}"/>`, 'Pepper the cat pawing at raindrops on the glass');
    case 'loaf':
      return wrap('0 0 76 40', 84, 44, `
        <text class="cat-zz" x="30" y="12" font-family="Fraunces, Georgia, serif" font-size="9" fill="currentColor">z</text>
        <g class="cat-breathe" style="transform-origin:42px 38px"><ellipse cx="42" cy="26" rx="28" ry="12" fill="${INK}"/><path d="M18 18 C 30 12, 52 12, 66 20" stroke="#f0a868" stroke-opacity=".45" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M68 28 C 74 36, 48 40, 26 35" stroke="#2f2a3a" stroke-width="6" fill="none" stroke-linecap="round"/></g>
        <path d="M10 19 L8 8 L17 15 Z M23 15 L27 5 L28 17 Z" fill="${INK}"/><circle cx="18" cy="25" r="11" fill="${INK}"/>
        <path d="M12 25 q2.5 2 5 0 M20 24.5 q2.5 2 5 0" stroke="#8a7f99" stroke-width="1.3" fill="none" stroke-linecap="round"/>`, 'Pepper the cat curled up asleep in the warm glow');
    case 'sunbathe':
      return wrap('0 0 110 44', 122, 48, `
        <g class="cat-swish" style="transform-origin:92px 26px"><path d="M92 26 C 102 20, 108 14, 104 8" stroke="${INK}" stroke-width="5" fill="none" stroke-linecap="round"/></g>
        <path d="M30 36 L8 38 M88 34 L104 38" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
        <g class="cat-breathe" style="transform-origin:60px 40px"><ellipse cx="60" cy="30" rx="34" ry="10" fill="${INK}"/><path d="M34 22 C 50 18, 74 18, 90 24" stroke="#ffd98a" stroke-opacity=".7" stroke-width="2" fill="none" stroke-linecap="round"/></g>
        <path d="M12 21 L11 10 L20 18 Z M24 18 L29 8 L30 20 Z" fill="${INK}"/><circle cx="20" cy="28" r="11" fill="${INK}"/>
        <path d="M14 28 q2.5 2 5 0" stroke="#8a7f99" stroke-width="1.3" fill="none" stroke-linecap="round"/>`, 'Pepper the cat sprawled in a sunbeam');
    case 'alert':
      return wrap('0 0 70 110', 70, 110, `<path d="M46 74 C 58 80, 58 94, 50 106" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>
        ${back}<circle cx="35" cy="25" r="15" fill="${INK}"/>
        <path d="M22 20 L10 10 L30 13 Z M48 20 L60 10 L40 13 Z" fill="${INK}"/>`, 'Pepper the cat sitting alert during a warning');
    default: // 'sit' — looking up at the sky
      return wrap('0 0 70 110', 70, 110, `${tail()}${back}
        <circle cx="37" cy="24" r="15" fill="${INK}"/>
        <g class="cat-twitch" style="transform-origin:28px 15px"><path d="M24 17 L24 2 L34 12 Z" fill="${INK}"/></g><path d="M50 17 L52 2 L41 11 Z" fill="${INK}"/>`, 'Pepper the cat watching the sky');
  }
}

export function pepperPose(mood, warning) {
  if (warning) return 'alert';
  return { snowed: 'scarf', rainy: 'paw', fireside: 'loaf', linen: 'sunbathe' }[mood] || 'sit';
}

/** Pepper sits on the windowsill (absolutely positioned inside .window-wrap). */
export function pepperHtml(mood, warning) {
  if (!catsOn()) return '';
  const pose = pepperPose(mood, warning);
  return `<div class="cat-spot pepper-spot pose-${pose}">${pepperSvg(pose)}</div>`;
}

/** Biscuit hangs from the coldest clothesline tag. */
export function biscuitHtml({ scarf = false } = {}) {
  return `<svg class="cat cat-biscuit" width="60" height="96" viewBox="0 0 60 96" role="img" aria-label="Biscuit the cat, hanging from the coldest tag" data-cat="Biscuit">
    <path d="M22 32 C 20 22, 19 12, 20 4 M38 32 C 40 22, 41 12, 40 4" stroke="#f0a35a" stroke-width="7" stroke-linecap="round" fill="none"/>
    <circle cx="20" cy="4" r="4.5" fill="#fbe3c4"/><circle cx="40" cy="4" r="4.5" fill="#fbe3c4"/>
    <g class="cat-swish" style="transform-origin:40px 70px"><path d="M40 70 C 54 72, 56 88, 46 92" stroke="#f0a35a" stroke-width="6" fill="none" stroke-linecap="round"/></g>
    <ellipse cx="30" cy="60" rx="13" ry="17" fill="#f0a35a"/><ellipse cx="30" cy="63" rx="7" ry="11" fill="#fbe3c4"/>
    <path d="M18 55 q4 1 6 -1 M18 62 q4 1 6 -1 M42 55 q-4 1 -6 -1 M42 62 q-4 1 -6 -1" stroke="#c8742f" stroke-width="2" fill="none" stroke-linecap="round"/>
    <g class="cat-kick" style="transform-origin:30px 74px"><path d="M24 74 L22 86 M36 74 L38 86" stroke="#f0a35a" stroke-width="6" stroke-linecap="round"/><circle cx="22" cy="87" r="3.4" fill="#fbe3c4"/><circle cx="38" cy="87" r="3.4" fill="#fbe3c4"/></g>
    <path d="M18 26 L16 13 L27 21 Z M42 26 L44 13 L33 21 Z" fill="#f0a35a"/><path d="M19 23 L18 16 L24 20 Z M41 23 L42 16 L36 20 Z" fill="#efb8b0"/>
    <circle cx="30" cy="34" r="14" fill="#f0a35a"/>
    <path d="M26 22 l1 5 M30 21 v6 M34 22 l-1 5" stroke="#c8742f" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="30" cy="40" rx="7" ry="5" fill="#fbe3c4"/>
    <g class="cat-blink"><circle cx="25" cy="34" r="2.4" fill="#2b2638"/><circle cx="35" cy="34" r="2.4" fill="#2b2638"/></g>
    <path d="M28.6 38.4 h2.8 l-1.4 1.6 Z" fill="#e88a8a"/>
    <path d="M30 40.2 q -1.6 1.8 -3 .6 M30 40.2 q 1.6 1.8 3 .6" stroke="#2b2638" stroke-width=".9" fill="none" stroke-linecap="round"/>
    ${scarf ? `<path d="M19 45 Q30 51 41 45 L41 50 Q30 56 19 50 Z" fill="${SCARF}"/><path d="M34 50 l2 10 l4 -1 l-2 -9 Z" fill="${SCARF}"/>` : ''}
  </svg>`;
}

/** Mochi naps next to a heading. */
export function mochiHtml() {
  return `<svg class="cat cat-mochi" width="84" height="44" viewBox="0 0 76 40" role="img" aria-label="Mochi the cat, napping" data-cat="Mochi">
    <text class="cat-zz" x="30" y="12" font-family="Fraunces, Georgia, serif" font-size="9" fill="currentColor">z</text>
    <text class="cat-zz cat-zz2" x="34" y="9" font-family="Fraunces, Georgia, serif" font-size="7" fill="currentColor">z</text>
    <g class="cat-breathe" style="transform-origin:42px 38px"><ellipse cx="42" cy="26" rx="28" ry="12" fill="#f4e6cf"/><path d="M68 28 C 74 36, 48 40, 26 35" stroke="#e2cfae" stroke-width="6" fill="none" stroke-linecap="round"/></g>
    <path d="M10 19 L8 8 L17 15 Z M23 15 L27 5 L28 17 Z" fill="#f4e6cf"/><path d="M10.5 16.5 L9.5 11 L14 15 Z" fill="#efb8b0"/>
    <circle cx="18" cy="25" r="11" fill="#f4e6cf"/>
    <path d="M12 25 q2.5 2 5 0 M20 24.5 q2.5 2 5 0" stroke="#5b4a3a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
    <path d="M17.4 28 h2.2 l-1.1 1.3 Z" fill="#e9a3a3"/><ellipse cx="27" cy="33" rx="5" ry="3" fill="#fbf2e2"/>
  </svg>`;
}

/** Smudge peeks over a card's top edge and bats a yarn ball whose thread becomes the card's stitching. */
export function smudgeHtml() {
  return `
    <svg class="cat cat-smudge" width="64" height="44" viewBox="0 0 64 44" role="img" aria-label="Smudge the kitten, peeking over the card" data-cat="Smudge">
      <path d="M20 16 L18 3 L29 11 Z M44 16 L46 3 L35 11 Z" fill="#9ea4b1"/><path d="M21 13 L20 7 L26 11 Z M43 13 L44 7 L38 11 Z" fill="#efb8b0"/>
      <circle cx="32" cy="24" r="15" fill="#9ea4b1"/>
      <path d="M28 11 l1 5 M32 10 v6 M36 11 l-1 5" stroke="#7c8290" stroke-width="2" stroke-linecap="round"/>
      <ellipse cx="32" cy="31" rx="6" ry="4" fill="#c9cdd6"/>
      <g class="cat-blink"><circle cx="26" cy="25" r="3.6" fill="#2b2638"/><circle cx="38" cy="25" r="3.6" fill="#2b2638"/></g>
      <circle cx="27.2" cy="23.8" r="1.2" fill="#fff"/><circle cx="39.2" cy="23.8" r="1.2" fill="#fff"/>
      <path d="M30.6 29.4 h2.8 l-1.4 1.6 Z" fill="#e88a8a"/>
      <ellipse cx="20" cy="40" rx="6.5" ry="4.2" fill="#c9cdd6"/>
      <g class="cat-bat" style="transform-origin:42px 40px"><ellipse cx="45" cy="40" rx="6.5" ry="4.2" fill="#c9cdd6"/></g>
    </svg>
    <svg class="yarn" width="24" height="24" viewBox="0 0 30 30" aria-hidden="true"><circle cx="15" cy="15" r="12" fill="var(--yarn)"/><path d="M5 11 C 12 8, 20 9, 26 14 M4 17 C 12 13, 20 15, 26 20 M9 25 C 12 18, 18 10, 22 5" stroke="rgba(0,0,0,.28)" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>
    <svg class="yarn-thread" width="40" height="150" viewBox="0 0 40 150" aria-hidden="true"><path d="M22 2 C 30 10, 36 22, 33 40" fill="none" stroke="var(--yarn)" stroke-width="2" stroke-linecap="round"/><path d="M33 42 L33 150" fill="none" stroke="var(--yarn)" stroke-width="2" stroke-dasharray="6 5" stroke-linecap="round"/></svg>`;
}

/** Tap a cat: a purr wiggle and one small heart. */
export function wirePetting(root) {
  root.querySelectorAll('[data-cat]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      el.classList.remove('cat-pet');
      void el.getBoundingClientRect();
      el.classList.add('cat-pet');
      navigator.userActivation?.hasBeenActive && navigator.vibrate?.(12);
      const heart = document.createElement('span');
      heart.className = 'cat-heart';
      heart.textContent = '♥';
      heart.style.left = `${e.clientX}px`;
      heart.style.top = `${e.clientY}px`;
      document.body.append(heart);
      setTimeout(() => heart.remove(), 1300);
    });
  });
}
