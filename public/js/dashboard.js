// Hearthside screens: Today (window, tag, notes, clothesline, quilt, notebook) and Week (quilt + day story).
import * as f from './format.js';
import { icon, kind, label } from './icons.js';
import { biscuitHtml, catsOn, mochiHtml, pepperHtml, smudgeHtml } from './cats.js';
import { sceneFor, windowHtml } from './scene.js';
import { local, settings } from './state.js';
import { openSheet } from './ui.js';

const EMOJI = { freeze: '❄️', winter: '🌨️', severe: '⛈️', flood: '🌊', heat: '🔥', wind: '💨', tropical: '🌀', other: '⚠️' };
export const thresholdC = () => ((settings.get().prefs.freezeF - 32) * 5) / 9;
const HOUR = 3600_000;

const I = {
  wind: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8"/></svg>',
  drop: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/></svg>',
  rise: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 4v4M9 7l3-3 3 3"/></svg>',
  sun: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  umbrella: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12a9 9 0 0 1 18 0H3ZM12 12v6a2 2 0 0 0 4 0"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 18 4-6"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18Z"/></svg>',
  snow: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7"/></svg>',
  sunUp: '<svg viewBox="0 0 24 24" class="ico" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
};

const ymd = (t, tz) => { const p = f.localDate(t, tz); return `${p.year}-${p.month}-${p.day}`; };

/** First freezing stretch in the next ~36 h, else a freeze later in the 10-day outlook. */
export function freezeInfo(w) {
  const th = thresholdC();
  const tz = w.tz;
  const now = Date.now();
  const hrs = w.hourly.filter((h) => h.t >= now - HOUR && h.t <= now + 36 * HOUR);
  const i0 = hrs.findIndex((h) => h.tempC <= th);
  if (i0 >= 0) {
    let low = hrs[i0], i = i0;
    for (; i < hrs.length && hrs[i].tempC <= th + 0.25; i++) if (hrs[i].tempC < low.tempC) low = hrs[i];
    const start = hrs[i0].t;
    const night = ymd(f.localHour(start, tz) < 12 ? start - 12 * HOUR : start, tz);
    const today = ymd(now, tz);
    const when = night < today ? 'this morning' : night === today ? 'tonight' : night === ymd(now + 24 * HOUR, tz) ? 'tomorrow night' : `${f.weekday(start - 12 * HOUR, tz)} night`;
    const thawH = w.hourly.find((h) => h.t > low.t && h.tempC > th);
    return { on: true, soon: false, hard: low.tempC <= -3.9, low, hours: i - i0, night, when, thaw: thawH?.t, start };
  }
  const d = w.daily.slice(1).find((d) => d.minC <= th);
  if (d) return { on: true, soon: true, day: d, when: f.weekday(d.t + 12 * HOUR, tz) };
  return { on: false, coldest: coldestAhead(w) };
}

/** Coldest temperature still ahead (hourly for 7 days, then daily lows). Past lows never count. */
export function coldestAhead(w) {
  const now = Date.now();
  const fut = w.hourly.filter((h) => h.t > now);
  let best = fut.reduce((a, b) => (b.tempC < a.tempC ? b : a), fut[0] ?? { tempC: w.current.tempC, t: now });
  best = { tempC: best.tempC, t: best.t };
  const last = fut.length ? fut[fut.length - 1].t : now;
  for (const d of w.daily) if (d.t > last && d.minC < best.tempC) best = { tempC: d.minC, t: d.t + 6 * HOUR };
  return best;
}

/** When a low happens, in words: "tonight", "tomorrow morning", "Thursday morning". */
function lowWhen(t, tz) {
  const now = Date.now();
  const day = ymd(t, tz), today = ymd(now, tz), tomorrow = ymd(now + 24 * HOUR, tz);
  const h = f.localHour(t, tz);
  if (day === today) return h >= 17 ? 'tonight' : 'today';
  if (day === tomorrow && h < 10) return 'tonight';
  const name = day === tomorrow ? 'tomorrow' : new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(t);
  return h < 12 ? `${name} morning` : h < 17 ? `${name} afternoon` : `${name} night`;
}

/** Tonight's low: the coldest hour from now through the next morning (10 AM at least 6 h away). */
export function tonightLow(w) {
  const now = Date.now();
  let best = null;
  for (const h of w.hourly) {
    if (h.t < now) continue;
    if (!best || h.tempC < best.tempC) best = h;
    if (h.t > now + 6 * HOUR && f.localHour(h.t, w.tz) === 10) break;
  }
  return best ?? { tempC: w.current.tempC, t: now };
}
const nextLow = (w) => tonightLow(w);

/** Today's high from the hourly forecast still ahead (or so far), so it matches the tags. */
function todayHigh(w) {
  const now = Date.now(), today = ymd(now, w.tz);
  const rest = w.hourly.filter((h) => h.t >= now - HOUR && ymd(h.t, w.tz) === today);
  const hi = Math.max(w.current.tempC, ...rest.map((h) => h.tempC));
  return rest.length ? hi : w.daily[0].maxC;
}
function nextHigh(w, hoursAhead = 10) {
  const now = Date.now();
  const hrs = w.hourly.filter((h) => h.t >= now && h.t <= now + hoursAhead * HOUR);
  return hrs.reduce((a, b) => (b.tempC > a.tempC ? b : a), hrs[0] ?? { tempC: w.current.tempC, t: now });
}

function story(w, fz) {
  const c = w.current, tz = w.tz, k = kind(c.code), t = c.tempC;
  const h = f.localHour(Date.now(), tz);
  if (fz.on && !fz.soon) {
    return {
      lead: `${fz.hard ? 'Hard freeze' : 'Freeze'} ${fz.when}. Bottoming out at <em>${f.temp(fz.low.tempC)}</em> near ${f.hour(fz.low.t, tz)}.`,
      sub: 'Time to tuck everything in for the night.',
      pill: fz.hours >= 2 ? `Below ${f.temp(thresholdC())} for about ${fz.hours} hrs` : null,
    };
  }
  const openers = {
    clear: c.isDay ? (t >= 29 ? 'Sunny and warm.' : t <= 8 ? 'Sunny and crisp.' : 'Sunny and bright.') : t <= 8 ? 'Clear and crisp.' : 'Clear and calm.',
    partly: c.isDay ? 'A few clouds drifting by.' : 'Clouds drifting past the moon.',
    overcast: 'Soft gray skies.', fog: 'Misty and still.', rain: t < 8 ? 'Cold and rainy.' : 'Rain on the glass.',
    sleet: 'Icy rain tapping the glass.', snow: 'Snow is falling.', storm: 'Stormy out there.',
  };
  let trend;
  if (h >= 15 || h < 4) {
    const lo = nextLow(w);
    const lh = f.localHour(lo.t, tz);
    trend = lo.tempC < t - 1 ? `Dipping to <em>${f.temp(lo.tempC)}</em> by ${lh >= 5 && lh <= 8 ? 'dawn' : f.hour(lo.t, tz)}.` : `Holding near ${f.temp(t)} tonight.`;
  } else {
    const hi = nextHigh(w);
    trend = hi.tempC > t + 1 ? `Warming to ${f.temp(hi.tempC)} by ${f.hour(hi.t, tz)}.` : `Holding near ${f.temp(t)} today.`;
  }
  let sub;
  if (fz.soon) sub = `A freeze is possible ${fz.when} night — we’ll warn you.`;
  else if (k === 'storm') sub = 'Stay in, charge your phone, enjoy the rumble.';
  else if (k === 'rain' || k === 'sleet') sub = 'A good day for soup and a window seat.';
  else if (k === 'snow') sub = 'Hot cocoa is strongly recommended.';
  else if (t >= 32) sub = 'Find some shade and drink plenty of water.';
  else if (!c.isDay && nextLow(w).tempC < 7) sub = 'Cozy, but no freeze tonight.';
  else if (c.isDay && t >= 16 && t <= 27 && (k === 'clear' || k === 'partly')) sub = 'Go enjoy it while it lasts.';
  else sub = c.isDay ? 'A good day to be cozy.' : 'Quiet and calm outside.';
  return { lead: `${openers[k] ?? 'Calm outside.'} ${trend}`, sub, pill: null };
}

const patchColor = (maxC) => { const F = f.cToF(maxC); return F <= 40 ? '#9cd2e8' : F <= 52 ? '#b9dcec' : F <= 62 ? '#cfd3f2' : F <= 71 ? '#f2d6a6' : F <= 79 ? '#f2b45a' : '#ec8a62'; };
/** Is a day's patch "freezing"? For today, only count the hours still ahead. */
function freezingDay(w, d, i, th) {
  if (i > 0) return d.minC <= th;
  const now = Date.now(), today = ymd(now, w.tz);
  return w.hourly.some((h) => h.t >= now && ymd(h.t, w.tz) === today && h.tempC <= th);
}
const tagColor = (tC, th) => (tC <= th ? '#a9def2' : tC <= th + 4.4 ? '#cfe6f2' : tC <= 10 ? '#e6dcf0' : '#f2d6a6');

function pinnedNotes(alerts, tz) {
  return alerts.map((a, i) => {
    const official = a.source !== 'forecast';
    const kick = official ? (/warning/i.test(a.event) ? 'Official warning' : /watch/i.test(a.event) ? 'Official watch' : 'Official advisory') : 'Heads-up';
    const when = a.ends ? `until ${f.weekday(a.ends, tz)} ${f.clock(a.ends, tz)}` : a.onset && a.onset > Date.now() ? `starts ${f.weekday(a.onset, tz)} ${f.clock(a.onset, tz)}` : '';
    return `<button class="pinned ${official ? '' : 'forecast'} rise" style="--i:${i}" data-alert="${f.esc(a.id)}">
      <div class="kicker"><span>${kick}</span><span>${f.esc(when)}</span></div>
      <h3>${f.esc(a.event)}</h3><p>${f.esc(a.summary || a.headline)}</p><span class="more">Read the full note</span>
    </button>`;
  }).join('');
}

function checklistCard(fz) {
  const s = settings.get();
  if (!s.checklist.enabled || !s.checklist.items.length) return '';
  const done = new Set(local.get(`ww.check.${fz.night}`, []));
  const items = s.checklist.items;
  const n = items.filter((x) => done.has(x)).length;
  return `<section class="card rise" data-night="${fz.night}">
    <div class="card-head"><h2>Before bed</h2><span class="badge-cold" id="check-count">${n} of ${items.length} done</span></div>
    ${items.map((x) => `<label class="check-row"><input type="checkbox" data-item="${f.esc(x)}" ${done.has(x) ? 'checked' : ''}><span>${f.esc(x)}</span></label>`).join('')}
    <p class="note-text" style="margin-top:8px">Your list resets after the freeze. Edit it any time in Alerts.</p>
  </section>`;
}

function freezeWatchCard(w, fz) {
  const th = thresholdC();
  const lo = fz.soon ? fz.day.minC : fz.coldest.tempC;
  const min = th - 12 * 5 / 9, max = th + 18 * 5 / 9;
  const pct = (v) => Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
  const title = fz.soon ? `Freeze possible ${fz.when}` : 'Freeze watch';
  const text = fz.soon
    ? `Low near ${f.temp(lo)} ${fz.when} night. We’ll send a heads-up as it gets closer.`
    : `No freeze in the next 10 days. The coldest ahead is ${f.temp(lo)} ${lowWhen(fz.coldest.t, w.tz)} — ${Math.round(f.tempVal(lo) - f.tempVal(th))}° above your ${f.temp(th)} line.`;
  return `<section class="card rise">
    <div class="card-head"><h2>${title}</h2>${fz.soon ? '<span class="badge-cold">Heads-up</span>' : '<span class="badge-ok">All clear</span>'}</div>
    <p style="font-size:14.5px;line-height:1.45;color:var(--text)">${text}</p>
    <div class="fz-bar" aria-hidden="true"><div class="track"></div><div class="line" style="left:${pct(th)}%"></div><div class="dot" style="left:${pct(lo)}%"></div></div>
    <div class="fz-scale"><span>${f.temp(min)}</span><span style="left:${pct(th)}%">${f.temp(th)} your line</span><span>${f.temp(max)}</span></div>
  </section>`;
}

function clothesline(w, cat = {}) {
  const th = thresholdC();
  const tz = w.tz;
  const now = Date.now();
  const hrs = w.hourly.filter((h) => h.t >= now - HOUR);
  // Run until about 9 AM tomorrow (8–24 h out) so tonight's low is on the line.
  let end = hrs.findIndex((h, i) => i >= 8 && f.localHour(h.t, tz) === 9);
  if (end < 0 || end > 24) end = Math.min(hrs.length - 1, 18);
  const n = 7;
  let idx = Array.from({ length: n }, (_, i) => Math.round((i * end) / (n - 1)));
  const win = hrs.slice(0, end + 1);
  const iMax = win.reduce((a, h, i) => (h.tempC > win[a].tempC ? i : a), 0);
  const iMin = win.reduce((a, h, i) => (h.tempC < win[a].tempC ? i : a), 0);
  for (const target of [iMax, iMin]) {
    if (target === 0 || idx.includes(target)) continue;
    let best = 1;
    for (let j = 1; j < n; j++) if (Math.abs(idx[j] - target) < Math.abs(idx[best] - target)) best = j;
    idx[best] = target;
  }
  idx = [...new Set(idx)].sort((a, b) => a - b);
  const picks = idx.map((i) => hrs[i]).filter(Boolean);
  if (picks.length < 3) return '';
  picks[0] = { ...picks[0], tempC: w.current.tempC };
  const temps = picks.map((p) => p.tempC);
  const hi = Math.max(...temps), lo = Math.min(...temps);
  const span = Math.max(3, hi - lo);
  const pts = picks.map((p, i) => ({ x: 7 + (i * 86) / (picks.length - 1), y: 18 + ((hi - p.tempC) / span) * 78 }));
  // Smooth line through the pins (Catmull-Rom → cubic Bézier), extended to both edges.
  const all = [{ x: -4, y: pts[0].y - 4 }, ...pts, { x: 104, y: pts[pts.length - 1].y - 6 }];
  let d = `M${all[0].x} ${all[0].y}`;
  for (let i = 0; i < all.length - 1; i++) {
    const p0 = all[i - 1] || all[i], p1 = all[i], p2 = all[i + 1], p3 = all[i + 2] || p2;
    d += ` C${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  const anyFreeze = picks.some((p) => p.tempC <= th);
  const iCold = temps.indexOf(lo);
  const lineH = cat.biscuit ? Math.max(190, Math.round(pts[iCold].y) + 178) : 190;
  return `<section class="card rise">
    <div class="card-head"><h2>${f.localHour(now, tz) >= 15 || f.localHour(now, tz) < 4 ? 'Tonight on the line' : 'Today &amp; tonight'}</h2><span class="meta">until ${f.hour(picks[picks.length - 1].t, tz)} ${f.weekday(picks[picks.length - 1].t, tz)}</span></div>
    <div class="line-wrap" style="height:${lineH}px">
      <svg viewBox="0 0 100 190" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.6" vector-effect="non-scaling-stroke" style="color:var(--text-dim)"/></svg>
      ${picks.map((p, i) => `<div class="htag ${p.tempC <= th ? 'freezing' : ''}" style="left:${pts[i].x}%;top:${pts[i].y}px;--r:${i % 2 ? -2.5 : 2.5}deg;--sd:${-i * 0.7}s;--tc:${tagColor(p.tempC, th)}">
        <div class="pin"></div><div class="card-t"><span class="t">${i === 0 ? 'Now' : f.hour(p.t, tz)}</span><span class="v">${f.temp(p.tempC)}</span><span class="p">${p.pop >= 30 ? `${Math.round(p.pop / 10) * 10}%` : ''}</span></div>${cat.biscuit && i === iCold ? biscuitHtml({ scarf: cat.scarf }) : ''}</div>`).join('')}
    </div>
    <p class="note-text">${anyFreeze ? `White-rimmed tags are at or below your ${f.temp(th)} line.` : cat.biscuit ? 'Biscuit always hangs on the coldest tag.' : 'Tags turn icy blue as it cools; the line sags toward the low.'}</p>
  </section>`;
}

function quiltMini(w, mochi = false) {
  const days = w.daily.slice(0, 7);
  const th = thresholdC();
  const sum = (() => {
    const wet = days.findIndex((d) => d.pop >= 60);
    const first = days[0].maxC, last = days[days.length - 1].maxC;
    const trend = last > first + 3 ? 'Warming through the week' : last < first - 3 ? 'Cooling off through the week' : 'Steady temperatures all week';
    return wet > 0 ? `${trend}; ${label(days[wet].code).toLowerCase()} likely ${f.weekday(days[wet].t + 12 * HOUR, w.tz)} (${Math.round(days[wet].pop)}%).` : `${trend}, mostly dry.`;
  })();
  return `<section class="card rise ${mochi ? 'has-mochi' : ''}">
    ${mochi ? mochiHtml() : ''}
    <div class="card-head"><h2>This week’s quilt</h2><a class="link" href="#week" style="text-decoration:none">Open</a></div>
    <div class="quilt mini">${days.map((d, i) => `<a class="patch ${freezingDay(w, d, i, th) ? 'freezing' : ''}" href="#week/${i}" style="--pc:${patchColor(d.maxC)};--i:${i};text-decoration:none" aria-label="${f.weekday(d.t + 12 * HOUR, w.tz)}: high ${f.temp(d.maxC)}"><span class="d">${i === 0 ? 'Today' : f.weekday(d.t + 12 * HOUR, w.tz).slice(0, 2)}</span><span class="h">${f.tempVal(d.maxC)}</span></a>`).join('')}</div>
    <p class="note-text" style="margin-top:12px">${sum}</p>
  </section>`;
}

function notebook(w, smudge = false) {
  const c = w.current, d = w.daily[0], tz = w.tz;
  const uv = Math.round(d?.uv ?? 0);
  const uvText = uv < 3 ? 'low' : uv < 6 ? 'moderate' : uv < 8 ? 'high, wear sunscreen' : 'very high';
  const rain = d.precipMm >= 0.3 ? `${f.precip(d.precipMm)} today (${Math.round(d.pop)}%)` : d.pop >= 20 ? `${Math.round(d.pop)}% chance today` : 'None expected today';
  const row = (ico, k, v) => `<div class="nb-row">${ico}<span class="k">${k}</span><span class="v">${v}</span></div>`;
  return `<section class="card notebook rise ${smudge ? 'has-smudge' : ''}">
    ${smudge ? smudgeHtml() : ''}
    <h2 style="margin-bottom:6px">Notes from outside</h2>
    ${row(I.wind, 'Wind', `${f.speed(c.windKph)} ${f.speedUnit()} from the ${f.compass(c.windDir)}${c.gustKph > c.windKph + 8 ? `, gusts ${f.speed(c.gustKph)}` : ''}`)}
    ${row(I.drop, 'Humidity', `${Math.round(c.humidity)}%${c.dewC != null ? `, dew point ${f.temp(c.dewC)}` : ''}`)}
    ${row(I.rise, 'Sun', `${d.sunrise ? f.clock(d.sunrise, tz) : '–'} → ${d.sunset ? f.clock(d.sunset, tz) : '–'}`)}
    ${row(I.sun, 'UV', `${uv}, ${uvText}`)}
    ${row(I.umbrella, 'Rain', rain)}
    ${row(I.cloud, 'Sky', `${Math.round(c.cloud)}% cloud cover`)}
    ${row(I.gauge, 'Pressure', `${f.pressure(c.pressureHpa)} ${f.pressureUnit()}`)}
  </section>`;
}

export function renderToday(data, ctx) {
  const w = data.weather;
  const tz = w.tz;
  const fz = freezeInfo(w);
  const th = thresholdC();
  const s = sceneFor(w, ctx.mood, th);
  const st = story(w, fz);
  const c = w.current;
  const h = f.localHour(Date.now(), tz);
  const tonight = tonightLow(w);
  const highChip = h < 17 ? `High ${f.temp(todayHigh(w))}` : `Tomorrow ${f.temp(w.daily[1]?.maxC ?? w.daily[0].maxC)}`;
  const imminent = fz.on && !fz.soon;
  // Serious weather, serious app: during an official warning only Pepper stays (ears back).
  const warning = (data.alerts || []).some((a) => a.warning && a.source !== 'forecast');
  const extras = catsOn() && !warning;
  return {
    scene: s,
    html: `
      ${ctx.switcher || ''}
      ${pinnedNotes(data.alerts || [], tz)}
      <section class="hero rise" style="--i:1">
        <div class="window-wrap">${windowHtml(s)}${pepperHtml(ctx.mood, warning)}</div>
        <div class="hero-row">
          <div class="hero-words">
            <p class="lead">${st.lead}</p>
            <p class="sub">${st.sub}</p>
            <div class="chips">${st.pill ? `<span class="pill low">${st.pill}</span>` : `<span class="pill">${highChip}</span><span class="pill low">Tonight ${f.temp(tonight.tempC)}</span>`}</div>
          </div>
          <div class="tag-wrap" aria-label="Now ${f.temp(c.tempC)}, feels like ${f.temp(c.feelsC)}">
            <div class="tag-string"></div>
            <div class="tag"><div class="temp" data-count="${f.tempVal(c.tempC)}">${f.temp(c.tempC)}</div><div class="feels">${f.esc(c.label || label(c.code, c.isDay))} · feels ${f.temp(c.feelsC)}</div></div>
          </div>
        </div>
      </section>
      ${ctx.promo || ''}
      ${imminent ? checklistCard(fz) : freezeWatchCard(w, fz)}
      ${imminent && fz.thaw ? `<section class="card rise" style="display:flex;align-items:center;gap:14px"><span style="color:var(--accent);width:34px;height:34px;display:grid">${I.sunUp}</span><p style="font-size:14.5px;line-height:1.45"><strong>Thawing by ${f.hour(fz.thaw, tz)} ${f.weekday(fz.thaw, tz)}.</strong> High near ${f.temp((w.daily.find((d) => d.t + 24 * HOUR > fz.thaw) || w.daily[1]).maxC)}.</p></section>` : ''}
      ${clothesline(w, { biscuit: extras, scarf: ctx.mood === 'snowed' || imminent })}
      ${quiltMini(w, extras)}
      ${notebook(w, extras)}
      <footer class="foot">
        <button class="refresh" id="refresh-btn"><svg viewBox="0 0 24 24" class="ico" style="width:15px;height:15px" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg> Updated <span id="updated-ago">${f.ago(data.fetchedAt || w.updated)}</span></button>
        <span>Pull down to lower the lantern</span>
      </footer>`,
  };
}

// ---------- Week ----------
const tempWord = (c) => (c >= 32 ? 'Hot' : c >= 26 ? 'Warm' : c >= 18 ? 'Mild' : c >= 10 ? 'Cool' : c >= 2 ? 'Chilly' : 'Freezing');
const condWord = { clear: 'sunny', partly: 'partly cloudy', overcast: 'gray', fog: 'foggy', rain: 'rainy', sleet: 'icy', snow: 'snowy', storm: 'stormy' };
const cozyLine = { storm: 'A good day for soup and a window seat.', rain: 'Keep an umbrella by the door.', snow: 'Perfect for staying in.', sleet: 'Roads may be slick — take it slow.', fog: 'Drive gently in the morning.' };

function partsOfDay(w, day) {
  const tz = w.tz;
  const buckets = { Morning: [6, 11], Afternoon: [12, 17], Evening: [18, 21] };
  const out = [];
  for (const [name, [a, b]] of Object.entries(buckets)) {
    const hs = w.hourly.filter((h) => ymd(h.t, tz) === day.date && f.localHour(h.t, tz) >= a && f.localHour(h.t, tz) <= b);
    if (hs.length) out.push({ name, hs });
  }
  const next = ymd(day.t + 30 * HOUR, tz);
  const night = w.hourly.filter((h) => (ymd(h.t, tz) === day.date && f.localHour(h.t, tz) >= 22) || (ymd(h.t, tz) === next && f.localHour(h.t, tz) <= 5));
  if (night.length) out.push({ name: 'Overnight', hs: night });
  if (out.length < 4) return [];
  return out.map(({ name, hs }) => {
    const worst = hs.reduce((a, b) => (b.code > a.code ? b : a), hs[0]);
    const temp = name === 'Overnight' ? Math.min(...hs.map((h) => h.tempC)) : Math.max(...hs.map((h) => h.tempC));
    return { name, code: worst.code, isDay: name !== 'Overnight' && name !== 'Evening', temp };
  });
}

export function renderWeek(data, sel = 0) {
  const w = data.weather;
  const weekCat = catsOn() && !(data.alerts || []).some((a) => a.warning && a.source !== 'forecast');
  const tz = w.tz;
  const th = thresholdC();
  const days = w.daily.slice(0, 10);
  sel = Math.max(0, Math.min(days.length - 1, sel));
  const d = days[sel];
  const k = kind(d.code);
  const dayName = sel === 0 ? 'Today' : sel === 1 ? 'Tomorrow' : new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(d.t + 12 * HOUR);
  const parts = partsOfDay(w, d);
  const fz = freezeInfo(w);
  const coldest = coldestAhead(w);
  return `
    <header class="page-head rise ${weekCat ? 'with-cat' : ''}"><div><h1>The week ahead</h1><p>${f.esc(data.place?.name || 'Your place')} · next ${days.length} days · tap a patch</p></div>${weekCat ? mochiHtml() : ''}</header>
    <section class="quilt big rise" style="--i:1;margin-top:18px">
      ${days.map((x, i) => `<button class="patch ${freezingDay(w, x, i, th) ? 'freezing' : ''}" data-day="${i}" aria-pressed="${i === sel}" style="--pc:${patchColor(x.maxC)};--i:${i}" aria-label="${f.weekday(x.t + 12 * HOUR, tz)}, high ${f.temp(x.maxC)}, low ${f.temp(x.minC)}">
        <span class="d">${i === 0 ? 'Today' : f.weekday(x.t + 12 * HOUR, tz)}</span>${icon(x.code, true)}<span class="h">${f.temp(x.maxC)}</span><span class="l">${f.temp(x.minC)}</span></button>`).join('')}
    </section>
    <div class="legend rise" style="--i:2"><span>cool</span><span class="bars"><i style="background:#9cd2e8"></i><i style="background:#b9dcec"></i><i style="background:#cfd3f2"></i><i style="background:#f2d6a6"></i><i style="background:#f2b45a"></i><i style="background:#ec8a62"></i></span><span>warm</span></div>

    <section class="card rise" style="--i:3">
      <div class="day-head">
        <div><span class="kick">${dayName}</span><h2>${tempWord(d.maxC)} and ${condWord[k] || 'calm'}</h2></div>
        <div><div class="hi">${f.temp(d.maxC)}</div><div class="lo">low ${f.temp(d.minC)}</div></div>
      </div>
      <p style="margin-top:12px;font-size:14.5px;line-height:1.5">${f.esc(d.text && d.text.length <= 32 ? d.text.charAt(0) + d.text.slice(1).toLowerCase() : label(d.code, true))}. ${d.pop >= 20 ? `${Math.round(d.pop)}% chance of rain.` : 'Dry all day.'} ${cozyLine[k] || (d.maxC >= 18 && d.maxC <= 28 ? 'Get outside if you can.' : d.maxC < 10 ? 'Layer up.' : '')}</p>
      ${parts.length ? `<div class="parts">${parts.map((p) => `<div><span class="n">${p.name}</span>${icon(p.code, p.isDay)}<span class="v">${f.temp(p.temp)}</span></div>`).join('')}</div>` : ''}
      <div class="chip-row">
        ${d.precipMm >= 0.3 ? `<span class="pill">Rain ~${f.precip(d.precipMm)}</span>` : ''}
        ${d.gustKph ? `<span class="pill">Gusts ${f.speed(d.gustKph)} ${f.speedUnit()}</span>` : ''}
        ${d.uv != null ? `<span class="pill">UV ${Math.round(d.uv)}</span>` : ''}
        ${d.sunrise ? `<span class="pill">Sun ${f.clock(d.sunrise, tz)}–${f.clock(d.sunset, tz)}</span>` : ''}
      </div>
    </section>

    <section class="card rise" style="--i:4;display:flex;align-items:center;gap:14px">
      <span style="color:var(--cold);width:34px;height:34px;display:grid">${I.snow}</span>
      <p style="font-size:14.5px;line-height:1.45">${fz.on
        ? `<strong>Freeze ${fz.soon ? 'possible' : 'expected'} ${fz.when}${fz.soon ? ' night' : ''}.</strong> Low near ${f.temp(fz.soon ? fz.day.minC : fz.low.tempC)}.`
        : `<strong>No freeze in sight.</strong> The coldest ahead is ${f.temp(coldest.tempC)} ${lowWhen(coldest.t, tz)}, ${Math.round(f.tempVal(coldest.tempC) - f.tempVal(th))}° above your line.`}</p>
    </section>`;
}

export function openAlertSheet(a, tz) {
  const times = [a.onset && `<b>From</b> ${f.dateLong(a.onset, tz)}`, a.ends && `<b>Until</b> ${f.dateLong(a.ends, tz)}`].filter(Boolean).join('<br>');
  openSheet({
    title: `${EMOJI[a.category] || '⚠️'} ${a.event}`,
    className: 'alert-detail',
    html: `
      <p style="font-weight:800;font-size:16px;margin:4px 0 6px">${f.esc(a.headline)}</p>
      ${times ? `<p class="note">${times}</p>` : ''}
      <div class="sheet-section"><h4>What to know</h4><pre>${f.esc(a.description || a.summary)}</pre></div>
      ${a.instruction ? `<div class="sheet-section"><h4>What to do</h4><pre>${f.esc(a.instruction)}</pre></div>` : ''}
      <p class="note" style="margin-top:18px">${a.source === 'forecast' ? 'A heads-up based on the latest forecast for this place.' : 'Official alert from the national weather authority.'}</p>`,
  });
}
