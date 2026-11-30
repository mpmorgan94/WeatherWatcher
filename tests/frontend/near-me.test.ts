// @vitest-environment happy-dom
// Regression tests: in "Near me" mode nothing from the fixed home place may show up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { AUSTIN, LATE_MORNING, MONTERREY, diurnal, normalizedWeather } from '../helpers/fixtures';

const F = (f: number) => ((f - 32) * 5) / 9;
const shell = readFileSync('public/index.html', 'utf8');
const body = shell.slice(shell.indexOf('<body>') + 6, shell.indexOf('</body>')).replace(/<script[\s\S]*?<\/script>/g, '');
const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const payload = (place: typeof AUSTIN, tempAt: (t: number) => number, cc: string) => ({
  place: { lat: place.lat, lon: place.lon, name: place.name, cc, tz: place.tz },
  weather: normalizedWeather({ now: Date.now(), place, tempAt }),
  alerts: [],
});

let releaseHome: () => void;
let homeRequests = 0;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(LATE_MORNING);
  document.head.innerHTML = '<meta id="theme-color" name="theme-color" content=""><meta id="apple-title" name="apple-mobile-web-app-title" content=""><link id="manifest-link" rel="manifest" href="">';
  document.body.innerHTML = body;
  localStorage.clear();
  localStorage.setItem('ww.settings', JSON.stringify({ home: { lat: AUSTIN.lat, lon: AUSTIN.lon, name: 'Austin', cc: 'US' }, track: true, view: 'home', unit: 'auto', cats: false, animations: false }));
  localStorage.setItem('ww.current', JSON.stringify({ lat: MONTERREY.lat, lon: MONTERREY.lon, name: 'Monterrey', cc: 'MX', at: Date.now() }));
  // An old cached home forecast, so the app shows Austin and refetches it in the background.
  const stale = { ...payload(AUSTIN, diurnal(F(40), F(66)), 'US'), fetchedAt: Date.now() - 20 * 60_000 };
  localStorage.setItem(`ww.wx.${AUSTIN.lat.toFixed(2)},${AUSTIN.lon.toFixed(2)}`, JSON.stringify(stale));
  homeRequests = 0;
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const u = new URL(url, 'https://app.test');
    if (u.pathname === '/api/weather' && u.searchParams.get('lat') === String(AUSTIN.lat)) {
      homeRequests++;
      return new Promise((resolve) => { releaseHome = () => resolve(new Response(JSON.stringify(payload(AUSTIN, diurnal(F(40), F(66)), 'US')))); });
    }
    if (u.pathname === '/api/weather') return Promise.resolve(new Response(JSON.stringify(payload(MONTERREY, () => 30, 'MX'))));
    return Promise.resolve(new Response('{}'));
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Near me', () => {
  it('a slow home forecast arriving after tapping "Near me" never replaces the near-me data', async () => {
    await import('../../public/js/main.js');
    await flush();
    expect(homeRequests).toBe(1); // home refetch is in flight
    const nearMe = document.querySelector('[data-view="here"]') as HTMLButtonElement;
    expect(nearMe).not.toBeNull();
    nearMe.click();
    await flush();
    releaseHome(); // the old home request finally lands
    await flush();
    const view = document.getElementById('view')!;
    expect(document.getElementById('place-name')!.textContent).toBe('Near Monterrey');
    expect(view.querySelector('[data-view="here"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(view.querySelector('.tag .temp')!.textContent).toBe('30°');
    expect([...view.querySelectorAll('.htag .v')].every((v) => v.textContent === '30°')).toBe(true);
  });

  it('"Auto" units follow the place on screen: °C near Monterrey, °F back home', async () => {
    const fmt = await import('../../public/js/format.js');
    await import('../../public/js/main.js');
    await flush();
    expect(fmt.unit()).toBe('F');
    (document.querySelector('[data-view="here"]') as HTMLButtonElement).click();
    await flush();
    expect(fmt.unit()).toBe('C');
    expect(fmt.homeUnit()).toBe('F'); // notifications still follow the home place
    (document.querySelector('[data-view="home"]') as HTMLButtonElement).click();
    await flush();
    expect(fmt.unit()).toBe('F');
  });

  it('the Week tab has the same Home / Near me switch and shows the near-me place', async () => {
    location.hash = '#week';
    await import('../../public/js/main.js');
    await flush();
    (document.querySelector('[data-view="here"]') as HTMLButtonElement).click();
    await flush();
    const view = document.getElementById('view')!;
    expect(view.querySelector('.place-switch')).not.toBeNull();
    expect(view.querySelector('.page-head p')!.textContent).toMatch(/^Monterrey/);
    location.hash = '';
  });

  it('tapping the location pill while near me explains it edits the home place', async () => {
    await import('../../public/js/main.js');
    await flush();
    (document.querySelector('[data-view="here"]') as HTMLButtonElement).click();
    await flush();
    (document.getElementById('place-pill') as HTMLButtonElement).click();
    await flush();
    const sheet = document.querySelector('.sheet')!;
    expect(sheet.querySelector('h2')!.textContent).toBe('Home place');
    expect(sheet.textContent).toMatch(/near you in Monterrey/);
    expect(sheet.querySelector('#loc-show-home')!.textContent).toBe('Show Austin');
  });
});
