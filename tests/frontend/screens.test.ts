// @vitest-environment happy-dom
// Renders the real Today/Week screens from fixture data and checks every number agrees with the data and each other.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coldestAhead, freezeInfo, renderToday, renderWeek, thresholdC, tonightLow } from '../../public/js/dashboard.js';
import * as fmt from '../../public/js/format.js';
import { kind } from '../../public/js/icons.js';
import { sceneFor } from '../../public/js/scene.js';
import { DEFAULTS, settings } from '../../public/js/state.js';
import { moodFor, normalizeMood, resolveMood } from '../../public/js/themes.js';
import { AUSTIN, EVENING, HOUR, LATE_MORNING, MONTERREY, diurnal, normalizedWeather } from '../helpers/fixtures';

const F = (f: number) => ((f - 32) * 5) / 9;
const toF = (c: number) => Math.round((c * 9) / 5 + 32);
const dom = (html: string) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const num = (s: string | null | undefined) => Number((s ?? '').match(/-?\d+/)?.[0]);
const tags = (d: HTMLElement) => [...d.querySelectorAll('.htag')].map((t) => ({ label: t.querySelector('.t')!.textContent, v: num(t.querySelector('.v')!.textContent), el: t }));

function today(now: number, tempAt: (t: number) => number, extra: any = {}) {
  vi.setSystemTime(now);
  const weather = normalizedWeather({ now, tempAt, ...extra.fixture });
  const data = { weather, alerts: extra.alerts ?? [], place: { name: 'Austin' }, fetchedAt: now };
  const mood = extra.mood ?? resolveMood(settings.get().theme, weather, thresholdC());
  const out = renderToday(data, { mood });
  return { weather, out, d: dom(out.html), mood };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  settings.set({ ...structuredClone(DEFAULTS), home: { lat: AUSTIN.lat, lon: AUSTIN.lon, name: 'Austin', cc: 'US' } });
});
afterEach(() => vi.useRealTimers());

describe('format', () => {
  it('converts and rounds temperatures by unit', () => {
    settings.set({ unit: 'F' });
    expect(fmt.temp(0)).toBe('32°');
    expect(fmt.temp(-3.9)).toBe('25°');
    settings.set({ unit: 'C' });
    expect(fmt.temp(-3.9)).toBe('-4°');
    expect(fmt.tempU(21.6)).toBe('22°C');
  });
  it('auto units follow the saved place: °F for the US, °C for Mexico', () => {
    settings.set({ unit: 'auto' });
    expect(fmt.unit()).toBe('F');
    settings.set({ home: { lat: MONTERREY.lat, lon: MONTERREY.lon, cc: 'MX' } });
    expect(fmt.unit()).toBe('C');
  });
  it('formats times in the place’s time zone, in English', () => {
    expect(fmt.hour(EVENING, AUSTIN.tz)).toBe('8pm');
    expect(fmt.clock(EVENING, AUSTIN.tz)).toBe('8:00 PM');
    expect(fmt.weekday(EVENING, AUSTIN.tz)).toBe('Mon'); // it's already Tuesday in UTC
    expect(fmt.localHour(EVENING, 'Asia/Tokyo')).toBe(11);
  });
  it('converts wind, rain and pressure', () => {
    settings.set({ unit: 'F' });
    expect(fmt.speed(16.09)).toBe('10');
    expect(fmt.precip(12.7)).toBe('0.50 in');
    expect(fmt.precip(50.8)).toBe('2.0 in');
    expect(fmt.pressure(1013.25)).toBe('29.92');
    settings.set({ unit: 'C' });
    expect(fmt.speed(16.09)).toBe('16');
    expect(fmt.precip(3.24)).toBe('3.2 mm');
  });
  it('escapes HTML in user/place text', () => {
    expect(fmt.esc('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('moods', () => {
  const w = (code: number, tempC: number, isDay: boolean) => ({ current: { code, tempC, isDay } });
  it.each([
    [w(73, 5, true), 0, 'snowed'], [w(0, -1, false), 0, 'snowed'], [w(0, 1.5, false), F(36), 'snowed'],
    [w(63, 12, true), 0, 'rainy'], [w(95, 25, false), 0, 'rainy'],
    [w(0, 6, false), 0, 'fireside'], [w(0, 15, false), 0, 'lamplight'],
    [w(0, 20, true), 0, 'linen'], [w(2, 10, true), 0, 'linen'], [w(3, 20, true), 0, 'lamplight'], [w(45, 12, true), 0, 'lamplight'],
  ])('%j with line %d → %s', (weather, line, mood) => expect(moodFor(weather, line)).toBe(mood));
  it('maps legacy theme names and honors a pinned mood', () => {
    expect(normalizeMood('frost')).toBe('snowed');
    expect(normalizeMood('dawn')).toBe('linen');
    expect(normalizeMood('garbage')).toBe('auto');
    expect(resolveMood('fireside', w(0, 30, true), 0)).toBe('fireside');
  });
});

describe('window scene', () => {
  const W = (code: number, tempC: number, isDay: boolean) => ({ current: { code, tempC, isDay } });
  it('clear night: moon and stars, no sun', () => {
    const s = sceneFor(W(0, 12, false), 'lamplight', 0);
    expect(s).toMatchObject({ moon: true, sun: false });
    expect(s.effects).toEqual(['stars']);
  });
  it('clear day: sun, no stars', () => {
    const s = sceneFor(W(0, 20, true), 'linen', 0);
    expect(s.sun).toBe(true);
    expect(s.effects).not.toContain('stars');
  });
  it('thunderstorm: rain + lightning + droplets, no sun or moon', () => {
    const s = sceneFor(W(95, 22, true), 'rainy', 0);
    expect(s.effects).toEqual(expect.arrayContaining(['rain', 'lightning']));
    expect(s).toMatchObject({ drops: true, sun: false, moon: false, heavy: true });
  });
  it('snow: falling snow, snowy ground and sill, frost', () => {
    const s = sceneFor(W(73, -2, false), 'snowed', 0);
    expect(s.effects).toContain('snow');
    expect(s).toMatchObject({ frost: true, snowSill: true });
    expect(s.ground.capped).toBe(true);
  });
  it('freezing but clear: frost on the glass, no falling snow', () => {
    const s = sceneFor(W(0, -1, false), 'snowed', 0);
    expect(s.frost).toBe(true);
    expect(s.effects).not.toContain('snow');
  });
  it('fog and overcast', () => {
    expect(sceneFor(W(45, 10, true), 'lamplight', 0).effects).toEqual(['fog']);
    expect(sceneFor(W(3, 10, true), 'lamplight', 0).effects).toEqual(['clouds', 'overcast']);
  });
});

describe('forward-looking numbers (never use a low that already happened)', () => {
  it('tonightLow = coldest hour from now until ~10 AM tomorrow', () => {
    vi.setSystemTime(EVENING);
    const w = normalizedWeather({ now: EVENING, tempAt: diurnal(4, 16) }) as any;
    const lo = tonightLow(w);
    const window = w.hourly.filter((h: any) => h.t >= EVENING && h.t <= EVENING + 14 * HOUR);
    expect(lo.tempC).toBe(Math.min(...window.map((h: any) => h.tempC)));
    expect(lo.t).toBeGreaterThanOrEqual(EVENING);
    expect(fmt.localHour(lo.t, AUSTIN.tz)).toBe(3);
  });

  it('coldestAhead ignores this morning’s already-passed low', () => {
    vi.setSystemTime(LATE_MORNING);
    // Very cold this morning (past), milder from now on.
    const w = normalizedWeather({ now: LATE_MORNING, tempAt: (t) => (t < LATE_MORNING ? -5 : diurnal(6, 16)(t)) }) as any;
    expect(w.daily[0].minC).toBe(-5);
    const c = coldestAhead(w);
    expect(c.tempC).toBeGreaterThan(5);
    expect(c.t).toBeGreaterThan(LATE_MORNING);
  });

  it('freezeInfo: imminent / possible later / all clear', () => {
    vi.setSystemTime(EVENING);
    const imminent = freezeInfo(normalizedWeather({ now: EVENING, tempAt: diurnal(-2, 9) }) as any);
    expect(imminent).toMatchObject({ on: true, soon: false, when: 'tonight' });
    const later = normalizedWeather({ now: EVENING, tempAt: diurnal(5, 15) }) as any;
    later.daily[5].minC = -1;
    expect(freezeInfo(later)).toMatchObject({ on: true, soon: true });
    expect(freezeInfo(normalizedWeather({ now: EVENING, tempAt: diurnal(5, 15) }) as any)).toMatchObject({ on: false });
  });

  it('a freeze that already happened this morning does not count', () => {
    vi.setSystemTime(LATE_MORNING);
    const w = normalizedWeather({ now: LATE_MORNING, tempAt: (t) => (t < LATE_MORNING - 2 * HOUR ? -3 : diurnal(6, 16)(t)) }) as any;
    w.daily[0].minC = -3; // the daily record still shows it
    expect(freezeInfo(w).on).toBe(false);
  });
});

describe('Today screen: everything agrees', () => {
  it('evening: Tonight chip = clothesline’s lowest tag = coldest ahead; tags start at "Now" with the current temp', () => {
    const { d, weather } = today(EVENING, diurnal(F(42), F(64)));
    const t = tags(d);
    const chips = [...d.querySelectorAll('.hero-words .pill')].map((p) => p.textContent!);
    const tonight = num(chips.find((c) => c.startsWith('Tonight')));
    expect(t.length).toBeGreaterThanOrEqual(5);
    expect(t.length).toBeLessThanOrEqual(7);
    expect(t[0].label).toBe('Now');
    expect(t[0].v).toBe(toF(weather.current.tempC));
    expect(num(d.querySelector('.tag .temp')!.textContent)).toBe(t[0].v);
    expect(tonight).toBe(Math.min(...t.map((x) => x.v)));
    expect(tonight).toBe(42);
    expect(chips[0]).toMatch(/^Tomorrow \d+°$/); // after 5 PM the high chip looks ahead
    const fz = d.querySelector('.fz-bar')!.closest('.card')!.textContent!;
    expect(fz).toMatch(/coldest ahead is 42° tonight — 10° above your 32° line/);
    expect(d.querySelector('.lead')!.textContent).toMatch(/Dipping to 42° by/);
  });

  it('late morning: High chip = sentence’s peak = the highest tag; Tonight chip = lowest tag', () => {
    const { d } = today(LATE_MORNING, diurnal(F(40), F(66)));
    const t = tags(d);
    const chips = [...d.querySelectorAll('.hero-words .pill')].map((p) => p.textContent!);
    const high = num(chips.find((c) => c.startsWith('High')));
    expect(high).toBe(66);
    expect(Math.max(...t.map((x) => x.v))).toBe(high);
    expect(num(d.querySelector('.lead')!.textContent!.match(/Warming to (-?\d+)°/)![1])).toBe(high);
    expect(num(chips.find((c) => c.startsWith('Tonight')))).toBe(Math.min(...t.map((x) => x.v)));
    expect(d.querySelector('.line-wrap')!.closest('.card')!.querySelector('.meta')!.textContent).toMatch(/until 9am Tue/);
  });

  it('the freeze card’s margin is honest even with a warm freeze line (36°F)', () => {
    settings.set({ prefs: { freezeF: 36 } });
    const { d } = today(LATE_MORNING, (t) => (t < LATE_MORNING - 2 * HOUR ? F(35) : diurnal(F(42), F(64))(t)));
    const fz = d.querySelector('.fz-bar')!.closest('.card')!;
    expect(fz.textContent).toMatch(/All clear/);
    expect(fz.textContent).toMatch(/coldest ahead is 42° tonight — 6° above your 36° line/);
    const dot = parseFloat((fz.querySelector('.dot') as HTMLElement).style.left);
    const line = parseFloat((fz.querySelector('.line') as HTMLElement).style.left);
    expect(dot).toBeGreaterThan(line); // the dot sits on the warm side of the line
  });

  it('freeze night: checklist, freeze sentence, icy tags exactly where temps ≤ the line', () => {
    const { d, mood } = today(EVENING, diurnal(F(26), F(45)));
    expect(mood).toBe('fireside'); // 8 PM at ~45°F → chilly evening (current temp is above freezing)
    expect(d.textContent).toMatch(/Before bed/);
    expect(d.querySelector('.lead')!.textContent).toMatch(/^Freeze tonight\. Bottoming out at 26° near \d{1,2}(am|pm)\./);
    expect(d.querySelector('.hero-words .pill')!.textContent).toMatch(/^Below 32° for about \d+ hrs$/);
    const t = tags(d);
    for (const x of t) expect(x.el.classList.contains('freezing'), `${x.label} ${x.v}`).toBe(x.v <= 32);
    expect(d.querySelectorAll('.check-row')).toHaveLength(DEFAULTS.checklist.items.length);
    expect(d.querySelector('.fz-bar')).toBeNull(); // the checklist replaces the all-clear card
  });

  it('°C users see consistent °C everywhere', () => {
    settings.set({ unit: 'C' });
    const { d } = today(EVENING, diurnal(5, 18));
    const t = tags(d);
    expect(Math.min(...t.map((x) => x.v))).toBe(5);
    expect(num([...d.querySelectorAll('.hero-words .pill')].map((p) => p.textContent).find((c) => c!.startsWith('Tonight')))).toBe(5);
  });

  it('quilt preview shows 7 days with today first, colored by the high', () => {
    const { d, weather } = today(LATE_MORNING, diurnal(F(40), F(66)));
    const patches = [...d.querySelectorAll('.quilt.mini .patch')] as HTMLElement[];
    expect(patches).toHaveLength(7);
    expect(patches[0].querySelector('.d')!.textContent).toBe('Today');
    expect(num(patches[0].querySelector('.h')!.textContent)).toBe(toF(weather.daily[0].maxC));
    expect(patches[0].style.getPropertyValue('--pc')).toBe('#f2d6a6'); // 63–71°F bucket
  });

  it('pinned notes show official vs. heads-up alerts', () => {
    const alerts = [
      { id: 'nws:1', event: 'Freeze Warning', category: 'freeze', severity: 'moderate', warning: true, headline: 'h', summary: 'Low near 25.', source: 'official', ends: EVENING + 13 * HOUR },
      { id: 'fz:1', event: 'Freeze tonight', category: 'freeze', severity: 'moderate', warning: false, headline: 'h', summary: 'Low near 29°F.', source: 'forecast' },
    ];
    const { d } = today(EVENING, diurnal(F(42), F(60)), { alerts });
    const notes = [...d.querySelectorAll('.pinned')];
    expect(notes.map((n) => n.querySelector('.kicker span')!.textContent)).toEqual(['Official warning', 'Heads-up']);
    expect(notes[0].textContent).toMatch(/until Tue 9:00 AM/);
    expect(notes[1].classList.contains('forecast')).toBe(true);
  });
});

describe('cat companions', () => {
  it('all four appear on a calm day; Biscuit hangs on the coldest tag', () => {
    const { d } = today(EVENING, diurnal(F(42), F(64)), { mood: 'lamplight' });
    expect([...d.querySelectorAll('[data-cat]')].map((c) => (c as HTMLElement).dataset.cat)).toEqual(['Pepper', 'Biscuit', 'Mochi', 'Smudge']);
    const holder = d.querySelector('.cat-biscuit')!.closest('.htag')!;
    expect(num(holder.querySelector('.v')!.textContent)).toBe(Math.min(...tags(d).map((x) => x.v)));
  });
  it.each([['lamplight', 'sit'], ['snowed', 'scarf'], ['rainy', 'paw'], ['fireside', 'loaf'], ['linen', 'sunbathe']])('Pepper’s pose in %s is %s', (mood, pose) => {
    const { d } = today(EVENING, diurnal(F(42), F(64)), { mood });
    expect(d.querySelector('.cat-pepper')!.getAttribute('class')).toContain(`cat-pose-${pose}`);
  });
  it('during an official warning only Pepper stays, sitting alert', () => {
    const alerts = [{ id: 'nws:t', event: 'Tornado Warning', category: 'severe', severity: 'extreme', warning: true, headline: 'h', summary: 's', source: 'official' }];
    const { d } = today(EVENING, diurnal(F(42), F(64)), { alerts, mood: 'rainy' });
    const cats = [...d.querySelectorAll('[data-cat]')];
    expect(cats).toHaveLength(1);
    expect(cats[0].getAttribute('class')).toContain('cat-pose-alert');
  });
  it('a forecast heads-up is not a warning: cats stay', () => {
    const alerts = [{ id: 'fz:x', event: 'Freeze tonight', category: 'freeze', severity: 'moderate', warning: false, headline: 'h', summary: 's', source: 'forecast' }];
    expect(today(EVENING, diurnal(F(42), F(64)), { alerts }).d.querySelectorAll('[data-cat]')).toHaveLength(4);
  });
  it('the Cat companions switch removes them all', () => {
    settings.set({ cats: false });
    expect(today(EVENING, diurnal(F(42), F(64))).d.querySelectorAll('[data-cat]')).toHaveLength(0);
  });
  it('cats never contain numbers or buttons (they are decoration, not data)', () => {
    const { d } = today(EVENING, diurnal(F(42), F(64)));
    for (const c of d.querySelectorAll('[data-cat]')) {
      expect(c.querySelector('button, a, input')).toBeNull();
      expect(c.textContent!.replace(/z/g, '').trim()).toBe('');
    }
  });
});

describe('Week screen', () => {
  function week(sel: number) {
    vi.setSystemTime(LATE_MORNING);
    const weather = normalizedWeather({ now: LATE_MORNING, tempAt: diurnal(F(40), F(66)), codeAt: (t: number) => (t > LATE_MORNING + 40 * HOUR && t < LATE_MORNING + 50 * HOUR ? 95 : 1) });
    return { d: dom(renderWeek({ weather, alerts: [], place: { name: 'Austin' } }, sel)), weather };
  }
  it('shows 10 patches with highs and lows matching the daily data', () => {
    const { d, weather } = week(0);
    const p = [...d.querySelectorAll('.quilt.big .patch')];
    expect(p).toHaveLength(10);
    p.forEach((el, i) => {
      expect(num(el.querySelector('.h')!.textContent)).toBe(toF(weather.daily[i].maxC));
      expect(num(el.querySelector('.l')!.textContent)).toBe(toF(weather.daily[i].minC));
    });
  });
  it('the selected day’s story uses that day’s numbers and has 4 parts when hourly data covers it', () => {
    const { d, weather } = week(2);
    expect(d.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1);
    expect(d.querySelector('.day-head .kick')!.textContent).toBe('Wednesday');
    expect(num(d.querySelector('.day-head .hi')!.textContent)).toBe(toF(weather.daily[2].maxC));
    expect(d.querySelector('.day-head h2')!.textContent).toMatch(/stormy/); // thunderstorms that day
    const parts = [...d.querySelectorAll('.parts > div')].map((x) => x.querySelector('.n')!.textContent);
    expect(parts).toEqual(['Morning', 'Afternoon', 'Evening', 'Overnight']);
  });
  it('omits parts of day beyond the hourly forecast (day 9)', () => {
    expect(week(9).d.querySelector('.parts')).toBeNull();
  });
  it('clamps an out-of-range selection', () => {
    expect(week(42).d.querySelector('[aria-pressed="true"] .d')!.textContent).toBe(fmt.weekday(LATE_MORNING + 9 * 86400_000, AUSTIN.tz));
  });
});

describe('weather code kinds', () => {
  it.each([[0, 'clear'], [1, 'partly'], [2, 'partly'], [3, 'overcast'], [45, 'fog'], [61, 'rain'], [80, 'rain'], [66, 'sleet'], [73, 'snow'], [86, 'snow'], [95, 'storm'], [99, 'storm']])('%i → %s', (c, k) => expect(kind(c)).toBe(k));
});
