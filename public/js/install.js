// Install guidance tailored to the phone + browser. Android gets a one-tap install.
import { esc } from './format.js';
import { browser, isMobile, isStandalone } from './platform.js';
import { local, settings } from './state.js';
import { openSheet, toast } from './ui.js';

let deferred = null;
const listeners = new Set();
export const canPromptInstall = () => !!deferred;
export const onInstallChange = (fn) => listeners.add(fn);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e;
  listeners.forEach((fn) => fn());
  showBanner();
});
addEventListener('appinstalled', () => {
  deferred = null;
  hideBanner();
  toast('Installed! Open it from your home screen ✨');
});

const SHARE = `<svg class="share-glyph" viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const ADD = `<svg class="share-glyph" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v8M8 12h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const DOTS = '<b>⋮</b>';

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferred = null;
  listeners.forEach((fn) => fn());
  if (outcome === 'accepted') hideBanner();
  return outcome === 'accepted';
}

/** Short one-liner for the banner + full steps for the sheet. */
export function guide() {
  const name = esc(settings.get().appName);
  const b = browser();
  switch (b) {
    case 'ios-safari':
      return {
        short: `Tap ${SHARE} then <b>Add to Home Screen</b> to get alerts.`,
        steps: [
          `Tap the <b>Share</b> button ${SHARE} in Safari's toolbar. <span class="note">(On iOS 26, tap <b>•••</b> first, then <b>Share</b>.)</span>`,
          `Scroll down and tap <b>Add to Home Screen</b> ${ADD}.`,
          `Keep <b>Open as Web App</b> on, name it anything you like, then tap <b>Add</b>.`,
          `Open <b>${name}</b> from your Home Screen and turn on alerts.`,
        ],
        note: 'iPhone only delivers web-app notifications to apps added to the Home Screen (iOS 16.4+).',
      };
    case 'ios-chrome':
    case 'ios-edge':
    case 'ios-firefox':
      return {
        short: `Tap ${SHARE} in the address bar, then <b>Add to Home Screen</b>.`,
        steps: [
          b === 'ios-chrome' ? `Tap the <b>Share</b> button ${SHARE} at the right of the address bar.` : `Open the browser menu (<b>☰</b> or <b>•••</b>) and tap <b>Share</b> ${SHARE}.`,
          `Tap <b>Add to Home Screen</b> ${ADD} (you may need to tap <b>More</b> first).`,
          `Tap <b>Add</b>, then open <b>${name}</b> from your Home Screen.`,
        ],
        note: 'Works on iOS 16.4 and newer. If you don’t see the option, open this page in Safari.',
      };
    case 'ios-inapp':
    case 'android-inapp':
      return {
        short: 'Open this page in your browser to install it.',
        steps: [
          'You’re in an in-app browser (like Instagram or Facebook), which can’t install apps.',
          `Tap <b>•••</b> or ${DOTS} and choose <b>Open in ${b.startsWith('ios') ? 'Safari' : 'Chrome'}</b>.`,
          'Then follow the install steps shown there.',
        ],
      };
    case 'android-samsung':
      return {
        short: 'Tap <b>☰</b> → <b>Add page to</b> → <b>Home screen</b>.',
        steps: ['Tap the <b>☰</b> menu at the bottom right.', 'Tap <b>Add page to</b> → <b>Home screen</b>.', `Tap <b>Add</b>, then open <b>${name}</b> from your home screen.`],
      };
    case 'android-firefox':
      return {
        short: `Tap ${DOTS} → <b>Add app to Home screen</b>.`,
        steps: [`Tap the ${DOTS} menu.`, 'Tap <b>Add app to Home screen</b> (or <b>Install</b>).', 'Confirm with <b>Add</b>.'],
        note: 'For the smoothest experience on Android, Chrome is recommended.',
      };
    case 'android-chrome':
    case 'android-edge':
    case 'android-opera':
      return {
        short: 'Get freeze alerts right on your home screen.',
        steps: [`Tap the ${DOTS} menu at the top right.`, 'Tap <b>Install app</b> (or <b>Add to Home screen</b>).', 'Tap <b>Install</b>.'],
      };
    case 'desktop-safari':
      return { short: 'Choose <b>File → Add to Dock</b>.', steps: ['In the menu bar choose <b>File → Add to Dock…</b> (macOS Sonoma or newer).', 'Click <b>Add</b>.'] };
    case 'desktop-firefox':
      return { short: 'Open this page on your phone to install.', steps: ['Firefox on desktop can’t install web apps — it works great right here in the tab.', 'For alerts on the go, open this page on your phone.'] };
    default:
      return { short: 'Install for quick access and alerts.', steps: ['Click the install icon <b>⊕</b> at the right end of the address bar.', 'Click <b>Install</b>.'] };
  }
}

export function openInstallSheet() {
  const g = guide();
  openSheet({
    title: 'Install the app',
    html: `
      ${deferred ? `<button class="btn btn-primary" id="do-install" style="width:100%;margin-top:8px">Install ${esc(settings.get().appName)}</button><p class="note" style="text-align:center">One tap — no app store needed.</p>` : ''}
      <ol class="steps">${g.steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol>
      ${g.note ? `<p class="note boxed" style="margin-top:16px">${g.note}</p>` : ''}`,
    onMount: ({ el, close }) => el.querySelector('#do-install')?.addEventListener('click', async () => { if (await promptInstall()) close(); }),
  });
}

function bannerRoot() { return document.getElementById('install-root'); }

export function hideBanner() {
  const el = bannerRoot().querySelector('.install');
  if (!el) return;
  el.classList.remove('show');
  setTimeout(() => el.remove(), 500);
}

export function showBanner() {
  if (isStandalone()) return;
  const dismissed = local.get('ww.installDismissed', 0);
  if (Date.now() - dismissed < 3 * 86400_000) return;
  if (!isMobile && !deferred && browser() !== 'desktop-safari') return; // don't nag desktop users without an install path
  const g = guide();
  const name = esc(settings.get().appName);
  const action = deferred ? `<button class="btn btn-primary btn-small" data-install>Install</button>` : `<button class="btn btn-ghost btn-small" data-how>How?</button>`;
  bannerRoot().innerHTML = `
    <div class="install" role="dialog" aria-label="Install app">
      <img src="/icons/icon-192.png" alt="">
      <div class="grow"><b>${deferred ? `Install ${name}` : browser().startsWith('ios') ? 'Add to Home Screen' : 'Install the app'}</b><span>${g.short}</span></div>
      ${action}
      <button class="x" data-x aria-label="Dismiss"><svg viewBox="0 0 24 24" class="ico" style="width:16px;height:16px"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
    </div>`;
  const el = bannerRoot().querySelector('.install');
  el.querySelector('[data-install]')?.addEventListener('click', promptInstall);
  el.querySelector('[data-how]')?.addEventListener('click', openInstallSheet);
  el.querySelector('[data-x]').addEventListener('click', () => { local.set('ww.installDismissed', Date.now()); hideBanner(); });
  setTimeout(() => el.classList.add('show'), 50);
}
