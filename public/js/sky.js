// Ambient animated background. Effects layer freely: e.g. ['stars','clouds'] or ['rain','lightning'].
const rand = (a, b) => a + Math.random() * (b - a);

export class Sky {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.effects = [];
    this.parts = {};
    this.flash = 0;
    this.nextFlash = 0;
    this.nextShoot = performance.now() + rand(6000, 14000);
    this.shoot = null;
    this.enabled = true;
    this.light = false;
    this.last = 0;
    this.raf = 0;
    this.resize = this.resize.bind(this);
    this.frame = this.frame.bind(this);
    addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.resize();
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 1.75);
    this.w = innerWidth;
    this.h = innerHeight;
    this.c.width = Math.round(this.w * dpr);
    this.c.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.build();
    if (!this.running()) this.draw(0);
  }

  set({ effects = [], heavy = false, light = false }, enabled = true) {
    const key = effects.join(',') + heavy + light;
    this.enabled = enabled;
    if (key !== this.key) {
      this.key = key;
      this.effects = effects;
      this.heavy = heavy;
      this.light = light;
      this.build();
    }
    this.start();
  }

  build() {
    const area = this.w * this.h;
    const p = (this.parts = {});
    const has = (e) => this.effects.includes(e);
    if (has('stars')) p.stars = Array.from({ length: Math.min(160, Math.round(area / 7000)) }, () => ({ x: rand(0, this.w), y: rand(0, this.h * 0.75), r: rand(0.4, 1.5), ph: rand(0, 6.28), sp: rand(0.6, 1.8) }));
    if (has('snow')) p.snow = Array.from({ length: Math.min(this.heavy ? 260 : 150, Math.round(area / (this.heavy ? 3500 : 6500))) }, () => this.flake(true));
    if (has('rain')) p.rain = Array.from({ length: Math.min(this.heavy ? 320 : 180, Math.round(area / (this.heavy ? 2600 : 4800))) }, () => this.drop(true));
    if (has('clouds')) p.clouds = Array.from({ length: 6 }, (_, i) => ({ x: rand(-0.2, 1) * this.w, y: rand(0.02, 0.45) * this.h, r: rand(120, 260), sp: rand(4, 12), a: rand(0.05, 0.1) }));
    if (has('fog')) p.fog = Array.from({ length: 4 }, (_, i) => ({ y: this.h * (0.25 + i * 0.2), x: rand(0, this.w), sp: rand(6, 16) * (i % 2 ? -1 : 1), h: rand(120, 220) }));
    if (has('frost')) p.frost = Array.from({ length: Math.round(area / 14000) }, () => ({ x: rand(0, this.w), y: rand(0, this.h), s: rand(1.5, 3.5), ph: rand(0, 6.28), sp: rand(0.5, 1.4), vy: rand(-4, 4) }));
    if (has('embers')) p.embers = Array.from({ length: Math.round(area / 16000) }, () => this.ember(true));
    if (has('sun') || has('heat')) p.motes = Array.from({ length: Math.round(area / 20000) }, () => ({ x: rand(0, this.w), y: rand(0, this.h), r: rand(0.8, 2.2), vx: rand(-6, 6), vy: rand(-5, 3), ph: rand(0, 6.28) }));
  }

  flake(init) {
    return { x: rand(-20, this.w + 20), y: init ? rand(-this.h, this.h) : rand(-40, -10), r: rand(1, this.heavy ? 3.8 : 3), vy: rand(22, 60), sw: rand(10, 30), ph: rand(0, 6.28), o: rand(0.45, 0.95) };
  }
  drop(init) {
    return { x: rand(-50, this.w + 50), y: init ? rand(-this.h, this.h) : rand(-60, -20), l: rand(12, 24), vy: rand(650, 950), o: rand(0.18, 0.42) };
  }
  ember(init) {
    return { x: rand(0, this.w), y: init ? rand(0, this.h) : this.h + 10, r: rand(0.8, 2.4), vy: rand(-28, -12), vx: rand(-8, 8), ph: rand(0, 6.28), life: rand(0.5, 1) };
  }

  running() { return !!this.raf; }
  start() {
    if (!this.enabled || this.reduced.matches || document.hidden) {
      this.stop();
      this.draw(0);
      return;
    }
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt, now);
    this.draw(now);
    this.raf = requestAnimationFrame(this.frame);
  }

  update(dt, now) {
    const p = this.parts;
    const wind = this.heavy ? -90 : -45;
    p.snow?.forEach((f, i) => { f.y += f.vy * dt; f.ph += dt; f.x += Math.sin(f.ph) * f.sw * dt; if (f.y > this.h + 10) p.snow[i] = this.flake(false); });
    p.rain?.forEach((d, i) => { d.y += d.vy * dt; d.x += wind * dt; if (d.y > this.h + 20) p.rain[i] = this.drop(false); });
    p.clouds?.forEach((c) => { c.x += c.sp * dt; if (c.x - c.r > this.w) c.x = -c.r * 2; });
    p.fog?.forEach((f) => { f.x += f.sp * dt; });
    p.frost?.forEach((s) => { s.ph += s.sp * dt; s.y += s.vy * dt; if (s.y < -5) s.y = this.h; if (s.y > this.h + 5) s.y = 0; });
    p.embers?.forEach((e, i) => { e.y += e.vy * dt; e.ph += dt * 3; e.x += (e.vx + Math.sin(e.ph) * 10) * dt; if (e.y < this.h * 0.25 * e.life) p.embers[i] = this.ember(false); });
    p.motes?.forEach((m) => { m.x += m.vx * dt; m.y += m.vy * dt; m.ph += dt; if (m.x < -5) m.x = this.w; if (m.x > this.w + 5) m.x = 0; if (m.y < -5) m.y = this.h; if (m.y > this.h + 5) m.y = 0; });
    if (this.effects.includes('lightning')) {
      if (now > this.nextFlash) { this.flash = 1; this.bolt = this.makeBolt(); this.nextFlash = now + rand(4500, 11000); }
      this.flash = Math.max(0, this.flash - dt * 2.2);
    }
    if (p.stars) {
      if (!this.shoot && now > this.nextShoot) this.shoot = { x: rand(this.w * 0.2, this.w), y: rand(0, this.h * 0.3), t: 0 };
      if (this.shoot) { this.shoot.t += dt; if (this.shoot.t > 1.1) { this.shoot = null; this.nextShoot = now + rand(9000, 20000); } }
    }
  }

  makeBolt() {
    const pts = [[rand(this.w * 0.15, this.w * 0.85), 0]];
    while (pts[pts.length - 1][1] < this.h * rand(0.4, 0.65)) { const [x, y] = pts[pts.length - 1]; pts.push([x + rand(-40, 40), y + rand(25, 60)]); }
    return pts;
  }

  draw(now) {
    const { ctx, w, h, parts: p } = this;
    ctx.clearRect(0, 0, w, h);
    const t = now / 1000;
    const ink = this.light ? '255,255,255' : '255,255,255';

    if (this.effects.includes('aurora')) {
      for (let k = 0; k < 3; k++) {
        const g = ctx.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, 'rgba(93,255,181,0)'); g.addColorStop(0.3, `rgba(93,255,181,${0.12 - k * 0.03})`);
        g.addColorStop(0.6, `rgba(70,211,255,${0.1 - k * 0.025})`); g.addColorStop(1, 'rgba(185,139,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        const base = h * (0.12 + k * 0.07);
        ctx.moveTo(0, base);
        for (let x = 0; x <= w; x += 20) ctx.lineTo(x, base + Math.sin(x / 140 + t * 0.4 + k) * 26 + Math.sin(x / 60 + t * 0.7) * 8);
        for (let x = w; x >= 0; x -= 20) ctx.lineTo(x, base + 70 + Math.sin(x / 120 + t * 0.3 + k * 2) * 30);
        ctx.closePath();
        ctx.fill();
      }
    }
    if (p.stars) {
      ctx.fillStyle = '#fff8e6';
      for (const s of p.stars) { ctx.globalAlpha = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(s.ph + t * s.sp)); ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
      if (this.shoot) {
        const s = this.shoot, len = 120, k = s.t / 1.1;
        const x = s.x - k * 260, y = s.y + k * 130;
        const g = ctx.createLinearGradient(x, y, x + len, y - len / 2);
        g.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - k)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y - len / 2); ctx.stroke();
      }
    }
    if (this.effects.includes('sun') || this.effects.includes('heat')) {
      ctx.save();
      ctx.translate(w * 0.85, -h * 0.05);
      ctx.rotate(t * 0.02);
      for (let i = 0; i < 9; i++) {
        ctx.rotate((Math.PI * 2) / 9);
        const g = ctx.createLinearGradient(0, 0, 0, h * 0.9);
        g.addColorStop(0, `rgba(255,236,180,${this.light ? 0.16 : 0.07})`); g.addColorStop(1, 'rgba(255,236,180,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.lineTo(70, h * 0.9); ctx.lineTo(-70, h * 0.9); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    if (p.motes) {
      for (const m of p.motes) { ctx.globalAlpha = 0.25 + 0.25 * Math.sin(m.ph * 2); ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (p.clouds) {
      for (const c of p.clouds) {
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
        g.addColorStop(0, `rgba(${ink},${c.a})`); g.addColorStop(1, `rgba(${ink},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r * 1.6, c.r * 0.7, 0, 0, 6.283); ctx.fill();
      }
    }
    if (p.fog) {
      for (const f of p.fog) {
        const x = ((f.x % (w * 2)) + w * 2) % (w * 2) - w;
        const g = ctx.createLinearGradient(0, f.y - f.h / 2, 0, f.y + f.h / 2);
        g.addColorStop(0, 'rgba(235,240,250,0)'); g.addColorStop(0.5, 'rgba(235,240,250,0.09)'); g.addColorStop(1, 'rgba(235,240,250,0)');
        ctx.fillStyle = g; ctx.fillRect(x, f.y - f.h / 2, w * 2, f.h);
      }
    }
    if (p.frost) {
      ctx.strokeStyle = '#e9fbff'; ctx.lineWidth = 1;
      for (const s of p.frost) {
        ctx.globalAlpha = Math.max(0, Math.sin(s.ph)) * 0.8;
        ctx.beginPath(); ctx.moveTo(s.x - s.s, s.y); ctx.lineTo(s.x + s.s, s.y); ctx.moveTo(s.x, s.y - s.s * 1.6); ctx.lineTo(s.x, s.y + s.s * 1.6); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (p.rain) {
      ctx.strokeStyle = this.light ? 'rgba(90,110,170,0.5)' : 'rgba(190,215,255,1)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      const wind = this.heavy ? -90 : -45;
      for (const d of p.rain) { ctx.globalAlpha = d.o; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + (wind / d.vy) * d.l, d.y + d.l); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (p.snow) {
      ctx.fillStyle = '#ffffff';
      for (const f of p.snow) { ctx.globalAlpha = f.o; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (p.embers) {
      for (const e of p.embers) {
        const a = 0.4 + 0.4 * Math.sin(e.ph * 2);
        ctx.fillStyle = `rgba(255,${150 + Math.round(60 * Math.sin(e.ph))},80,${a})`;
        ctx.shadowColor = 'rgba(255,140,60,0.8)'; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 6.283); ctx.fill();
      }
      ctx.shadowBlur = 0;
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(230,225,255,${this.flash * 0.22})`; ctx.fillRect(0, 0, w, h);
      if (this.bolt && this.flash > 0.55) {
        ctx.strokeStyle = `rgba(255,255,255,${(this.flash - 0.55) * 2})`; ctx.lineWidth = 2.2; ctx.shadowColor = '#c3a6ff'; ctx.shadowBlur = 16;
        ctx.beginPath(); this.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.shadowBlur = 0;
      }
    }
  }
}
