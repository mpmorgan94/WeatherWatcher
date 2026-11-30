import * as f from './format.js';
import { icon, kind, label } from './icons.js';
import { settings } from './state.js';
import { openSheet } from './ui.js';

const EMOJI = { freeze: '❄️', winter: '🌨️', severe: '⛈️', flood: '🌊', heat: '🔥', wind: '💨', tropical: '🌀', other: '⚠️' };
const thresholdC = () => ((settings.get().prefs.freezeF - 32) * 5) / 9;

const I = {
  drop: '<svg viewBox="0 0 24 24" class="ico"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  wind: '<svg viewBox="0 0 24 24" class="ico"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  sun: '<svg viewBox="0 0 24 24" class="ico"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  therm: '<svg viewBox="0 0 24 24" class="ico"><path d="M10 13V5a2 2 0 1 1 4 0v8a4 4 0 1 1-4 0Z" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  rise: '<svg viewBox="0 0 24 24" class="ico"><path d="M4 18h16M7 14a5 5 0 0 1 10 0M12 3v5M9 6l3-3 3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" class="ico"><path d="M4 18a8 8 0 1 1 16 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="m12 18 4-6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  umbrella: '<svg viewBox="0 0 24 24" class="ico"><path d="M3 12a9 9 0 0 1 18 0H3ZM12 12v6a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  clock: '<svg viewBox="0 0 24 24" class="ico"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" class="ico"><rect x="3" y="5" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  snow: '<svg viewBox="0 0 24 24" class="ico"><path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

function freezeInfo(w) {
  const th = thresholdC();
  const tz = w.tz;
  const now = Date.now();
  const hrs = w.hourly.filter((h) => h.t >= now - 3600_000);
  const i0 = hrs.findIndex((h) => h.tempC <= th);
  if (i0 >= 0) {
    let low = hrs[i0], n = 0;
    for (let i = i0; i < hrs.length && hrs[i].tempC <= th + 0.25; i++, n++) if (hrs[i].tempC < low.tempC) low = hrs[i];
    // A freeze starting after midnight belongs to the previous evening's "night".
    const ymd = (t) => { const p = f.localDate(t, tz); return `${p.year}-${p.month}-${p.day}`; };
    const start = hrs[i0].t;
    const night = ymd(f.localHour(start, tz) < 12 ? start - 12 * 3600_000 : start);
    const when = night < ymd(now) ? 'this morning' : night === ymd(now) ? 'tonight' : night === ymd(now + 86400_000) ? 'tomorrow night' : `${f.weekday(start - 12 * 3600_000, tz)} night`;
    return { on: true, title: `Freeze ${when}`, text: `Low near ${f.temp(low.tempC)} around ${f.hour(low.t, tz)}${n >= 2 ? ` · below ${f.temp(th)} for ~${n} hrs` : ''}`, hard: low.tempC <= -3.9 };
  }
  const d = w.daily.slice(1).find((d) => d.minC <= th);
  if (d) return { on: true, title: `Freeze possible ${f.weekday(d.t + 12 * 3600_000, tz)}`, text: `Low near ${f.temp(d.minC)} — we'll alert you as it gets closer.`, soon: true };
  const coldest = w.daily.reduce((a, b) => (b.minC < a.minC ? b : a), w.daily[0]);
  return { on: false, title: 'No freeze ahead', text: `Next 10 days stay above ${f.temp(th)}. Coldest: ${f.temp(coldest.minC)} ${f.weekday(coldest.t + 12 * 3600_000, tz)}.` };
}

function vibe(w, alerts, fz) {
  const c = w.current;
  const k = kind(c.code);
  const t = c.tempC;
  if (alerts.some((a) => a.severity === 'extreme')) return 'Serious weather nearby — please check the alert below and stay safe.';
  if (fz.on && !fz.soon) return fz.hard ? 'Hard freeze coming. Drip faucets, wrap pipes, and bring the pets in. 🧣' : 'Freeze on the way — tuck in your plants and grab a cozy blanket. 🧣';
  if (k === 'storm') return 'Storms around. Stay in, charge your phone, and enjoy the rumble.';
  if (k === 'snow') return 'Snow day energy. Hot cocoa is strongly recommended. ☕';
  if (k === 'rain' || k === 'sleet') return t < 8 ? 'Cold and rainy — perfect for a blanket and a good book.' : 'Rainy and cozy. Don’t forget an umbrella. ☔';
  if (k === 'fog') return 'Misty and mysterious out there. Drive gently.';
  if (t <= 2) return c.isDay ? 'Crisp and frosty. Scarf weather for sure.' : 'A cocoa kind of night. Bundle up. ✨';
  if (t >= 35) return 'Scorcher! Hydrate, find shade, and check on your neighbors.';
  if (t >= 29) return 'Warm one today — sunscreen and cold drinks.';
  if (!c.isDay && k === 'clear') return 'Clear skies tonight. Great for stargazing. 🌙';
  if (k === 'overcast') return 'Soft gray skies. A slow, cozy kind of day.';
  if (t >= 16 && t <= 27) return 'Beautiful out there. Go enjoy it.';
  return c.isDay ? 'Light jacket weather.' : 'Cool and calm tonight.';
}

const thermo = (on) => `<svg class="thermo" viewBox="0 0 46 64" aria-hidden="true">
  <rect x="17" y="4" width="12" height="40" rx="6" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="2.5"/>
  <circle cx="23" cy="50" r="10" fill="${on ? 'var(--cold)' : 'var(--ok)'}"/>
  <rect class="mercury" x="20.5" y="${on ? 26 : 14}" width="5" height="${on ? 20 : 32}" rx="2.5" fill="${on ? 'var(--cold)' : 'var(--ok)'}"/>
  ${on ? '<g stroke="var(--cold)" stroke-width="2" stroke-linecap="round"><path d="M38 10v8M34.5 12l7 4M34.5 16l7-4"/></g>' : ''}
</svg>`;

function alertWhen(a, tz) {
  if (a.ends) return `Until ${f.weekday(a.ends, tz)} ${f.clock(a.ends, tz)}`;
  if (a.onset && a.onset > Date.now()) return `Starts ${f.weekday(a.onset, tz)} ${f.clock(a.onset, tz)}`;
  return a.source === 'forecast' ? 'Forecast heads-up' : 'In effect';
}

export function renderDashboard(data, ctx) {
  const { weather: w, alerts = [] } = data;
  const tz = w.tz;
  const c = w.current;
  const today = w.daily[0];
  const fz = freezeInfo(w);
  const th = thresholdC();
  let i = 0;
  const rise = () => `rise" style="--i:${i++}`;

  const hours = w.hourly.filter((h) => h.t >= Date.now() - 3600_000).slice(0, 25);
  const days = w.daily.slice(0, 10);
  const gmin = Math.min(...days.map((d) => d.minC));
  const gmax = Math.max(...days.map((d) => d.maxC));
  const span = Math.max(1, gmax - gmin);

  const uv = today?.uv ?? 0;
  const uvText = uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme';

  return `
    ${ctx.switcher || ''}
    <section class="hero ${rise()}">
      <div class="hero-icon">${icon(c.code, c.isDay)}</div>
      <div class="hero-temp" data-count="${f.tempVal(c.tempC)}">${f.tempVal(c.tempC)}<sup>°${f.unit()}</sup></div>
      <div class="hero-cond">${f.esc(label(c.code, c.isDay))}</div>
      <div class="hero-sub">Feels like ${f.temp(c.feelsC)} · H ${f.temp(today.maxC)} · L ${f.temp(today.minC)}</div>
      <p class="hero-line">${vibe(w, alerts, fz)}</p>
    </section>

    ${alerts.map((a) => `
      <button class="card alert-card ${rise()}" data-alert="${f.esc(a.id)}" data-sev="${a.severity}">
        <span class="emoji">${EMOJI[a.category] || '⚠️'}</span>
        <span class="grow"><h3>${f.esc(a.event)}</h3><p>${f.esc(a.summary || a.headline)}</p><span class="tag">${f.esc(alertWhen(a, tz))}</span></span>
      </button>`).join('')}

    ${ctx.promo || ''}

    <section class="card freeze ${fz.on ? 'is-on' : ''} ${rise()}">
      ${thermo(fz.on)}
      <div><div class="card-title" style="margin-bottom:4px">${I.snow} Freeze watch · ${f.temp(th)}</div><h3>${f.esc(fz.title)}</h3><p>${f.esc(fz.text)}</p></div>
    </section>

    <section class="card ${rise()}">
      <div class="card-title">${I.clock} Next 24 hours</div>
      <div class="hourly">
        ${hours.map((h, idx) => `
          <div class="hour ${idx === 0 ? 'now' : ''} ${h.tempC <= th ? 'freezing' : ''}">
            <span class="t">${idx === 0 ? 'Now' : f.hour(h.t, tz)}</span>
            <span class="i">${icon(h.code, h.isDay)}</span>
            <span class="v">${f.temp(idx === 0 ? c.tempC : h.tempC)}</span>
            <span class="p">${h.pop >= 20 ? `${Math.round(h.pop / 10) * 10}%` : ''}</span>
          </div>`).join('')}
      </div>
    </section>

    <section class="card ${rise()}">
      <div class="card-title">${I.calendar} 10-day forecast</div>
      ${days.map((d, idx) => {
        const left = ((d.minC - gmin) / span) * 100;
        const width = Math.max(6, ((d.maxC - d.minC) / span) * 100);
        return `<div class="day">
          <span class="n">${idx === 0 ? 'Today' : f.weekday(d.t + 12 * 3600_000, tz)}</span>
          <span class="ip"><span class="i">${icon(d.code, true)}</span>${d.pop >= 20 ? `<span class="p">${Math.round(d.pop / 10) * 10}%</span>` : ''}</span>
          <span class="lo ${d.minC <= th ? 'freezing' : ''}">${f.temp(d.minC)}</span>
          <span class="range"><i style="left:${left}%;width:${width}%;--bgw:${(100 / width) * 100}%;background-position:${(left / Math.max(1, 100 - width)) * 100}% 0"></i></span>
          <span class="hi">${f.temp(d.maxC)}</span>
        </div>`;
      }).join('')}
    </section>

    <section class="grid">
      <div class="card ${rise()}"><div class="stat-label">${I.therm} Feels like</div><div class="stat-value">${f.temp(c.feelsC)}</div><div class="stat-note">${c.feelsC < c.tempC - 1.5 ? 'Wind makes it feel colder.' : c.feelsC > c.tempC + 1.5 ? 'Humidity makes it feel warmer.' : 'Close to the actual temperature.'}</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.drop} Humidity</div><div class="stat-value">${Math.round(c.humidity)}<small>%</small></div><div class="stat-note">${c.dewC != null ? `Dew point ${f.temp(c.dewC)}` : ''}</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.wind} Wind</div><div class="stat-value">${f.speed(c.windKph)}<small>${f.speedUnit()}</small></div><div class="stat-note"><svg class="compass" viewBox="0 0 24 24" style="transform:rotate(${c.windDir + 180}deg)"><path d="M12 3l5 16-5-4-5 4 5-16Z" fill="currentColor"/></svg> From ${f.compass(c.windDir)} · gusts ${f.speed(c.gustKph)}</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.sun} UV index</div><div class="stat-value">${Math.round(uv)}</div><div class="stat-note">${uvText} today</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.rise} Sunrise</div><div class="stat-value" style="font-size:24px">${today.sunrise ? f.clock(today.sunrise, tz) : '–'}</div><div class="stat-note">Sunset ${today.sunset ? f.clock(today.sunset, tz) : '–'}</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.umbrella} Precipitation</div><div class="stat-value" style="font-size:24px">${f.precip(today.precipMm || 0)}</div><div class="stat-note">${Math.round(today.pop || 0)}% chance today</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.gauge} Pressure</div><div class="stat-value" style="font-size:24px">${f.pressure(c.pressureHpa)}<small>${f.pressureUnit()}</small></div><div class="stat-note">Cloud cover ${Math.round(c.cloud)}%</div></div>
      <div class="card ${rise()}"><div class="stat-label">${I.therm} Tonight</div><div class="stat-value">${f.temp(w.daily[1]?.minC ?? today.minC)}</div><div class="stat-note">Overnight low</div></div>
    </section>

    <footer class="footer">
      <button class="refresh" id="refresh-btn"><svg viewBox="0 0 24 24" class="ico" style="width:16px;height:16px"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg> Updated <span id="updated-ago">${f.ago(data.fetchedAt || w.updated)}</span></button>
    </footer>`;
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
      <p class="note" style="margin-top:18px">${a.source === 'forecast' ? 'Heads-up based on the latest forecast for this location.' : 'Official alert from the national weather authority.'}</p>`,
  });
}
