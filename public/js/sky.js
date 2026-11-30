// Animated weather inside the window glass. Effects layer freely, e.g. ['stars','clouds'] or ['rain','lightning'].
const rand = (a, b) => a + Math.random() * (b - a);

export class Sky {
  constructor(canvas, { effects = [], heavy = false, enabled = true } = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.effects = effects;
    this.heavy = heavy;
    this.enabled = enabled;
    this.parts = {};
    this.flash = 0;
    this.nextFlash = performance.now() + rand(1500, 4000);
    this.nextShoot = performance.now() + rand(5000, 12000);
    this.raf = 0;
    this.frame = this.frame.bind(this);
    this.onVis = () => (document.hidden ? this.stop() : this.start());
    document.addEventListener('visibilitychange', this.onVis);
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.start();
  }

  destroy() {
    this.stop();
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = r.width;
    this.h = r.height;
    this.c.width = Math.round(this.w * dpr);
    this.c.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.build();
    if (!this.raf) this.draw(performance.now());
  }

  has(e) { return this.effects.includes(e); }

  build() {
    const area = this.w * this.h;
    const p = (this.parts = {});
    if (this.has('stars')) p.stars = Array.from({ length: Math.max(26, Math.round(area / 2600)) }, () => ({ x: rand(0, this.w), y: rand(0, this.h * 0.62), r: rand(0.5, 1.6), ph: rand(0, 6.28), sp: rand(0.6, 1.8) }));
    if (this.has('snow')) p.snow = Array.from({ length: Math.round(area / (this.heavy ? 900 : 1700)) }, () => this.flake(true));
    if (this.has('rain')) p.rain = Array.from({ length: Math.round(area / (this.heavy ? 650 : 1150)) }, () => this.drop(true));
    if (this.has('clouds')) p.clouds = Array.from({ length: this.has('overcast') ? 7 : 4 }, () => ({ x: rand(-0.2, 1.1) * this.w, y: rand(0.05, 0.5) * this.h, r: rand(40, 80), sp: rand(3, 8), a: this.has('overcast') ? rand(0.14, 0.22) : rand(0.16, 0.28) }));
    if (this.has('fog')) p.fog = Array.from({ length: 4 }, (_, i) => ({ y: this.h * (0.3 + i * 0.17), x: rand(0, this.w), sp: rand(5, 12) * (i % 2 ? -1 : 1), h: rand(50, 90) }));
  }

  flake(init) { return { x: rand(-10, this.w + 10), y: init ? rand(-this.h, this.h) : rand(-20, -5), r: rand(0.9, this.heavy ? 3 : 2.4), vy: rand(16, 42), sw: rand(8, 22), ph: rand(0, 6.28), o: rand(0.55, 1) }; }
  drop(init) { return { x: rand(-30, this.w + 30), y: init ? rand(-this.h, this.h) : rand(-40, -10), l: rand(8, 16), vy: rand(380, 560), o: rand(0.25, 0.55) }; }

  start() {
    if (!this.enabled || this.reduced.matches || document.hidden) { this.stop(); this.draw(performance.now()); return; }
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); }
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  frame(now) {
    if (!this.c.isConnected) { this.destroy(); return; }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.update(dt, now);
    this.draw(now);
    this.raf = requestAnimationFrame(this.frame);
  }

  update(dt, now) {
    const p = this.parts;
    const wind = this.heavy ? -70 : -35;
    p.snow?.forEach((f, i) => { f.y += f.vy * dt; f.ph += dt; f.x += Math.sin(f.ph) * f.sw * dt; if (f.y > this.h + 6) p.snow[i] = this.flake(false); });
    p.rain?.forEach((d, i) => { d.y += d.vy * dt; d.x += wind * dt; if (d.y > this.h + 10) p.rain[i] = this.drop(false); });
    p.clouds?.forEach((c) => { c.x += c.sp * dt; if (c.x - c.r * 1.6 > this.w) c.x = -c.r * 1.6; });
    p.fog?.forEach((f) => { f.x += f.sp * dt; });
    if (this.has('lightning')) {
      if (now > this.nextFlash) { this.flash = 1; this.bolt = this.makeBolt(); this.nextFlash = now + rand(4500, 10000); }
      this.flash = Math.max(0, this.flash - dt * 2.2);
    }
    if (p.stars) {
      if (!this.shoot && now > this.nextShoot) this.shoot = { x: rand(this.w * 0.3, this.w), y: rand(0, this.h * 0.25), t: 0 };
      if (this.shoot) { this.shoot.t += dt; if (this.shoot.t > 0.9) { this.shoot = null; this.nextShoot = now + rand(9000, 20000); } }
    }
  }

  makeBolt() {
    const pts = [[rand(this.w * 0.2, this.w * 0.8), 0]];
    while (pts[pts.length - 1][1] < this.h * rand(0.45, 0.65)) { const [x, y] = pts[pts.length - 1]; pts.push([x + rand(-18, 18), y + rand(12, 26)]); }
    return pts;
  }

  draw(now) {
    const { ctx, w, h, parts: p } = this;
    if (!w) return;
    ctx.clearRect(0, 0, w, h);
    const t = now / 1000;
    if (p.stars) {
      ctx.fillStyle = '#fff8e6';
      for (const s of p.stars) { ctx.globalAlpha = 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(s.ph + t * s.sp)); ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
      if (this.shoot) {
        const s = this.shoot, k = s.t / 0.9, len = 50;
        const x = s.x - k * 110, y = s.y + k * 55;
        const g = ctx.createLinearGradient(x, y, x + len, y - len / 2);
        g.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - k)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y - len / 2); ctx.stroke();
      }
    }
    if (p.clouds) {
      for (const c of p.clouds) {
        const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
        g.addColorStop(0, `rgba(255,255,255,${c.a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r * 1.6, c.r * 0.65, 0, 0, 6.283); ctx.fill();
      }
    }
    if (p.fog) {
      for (const f of p.fog) {
        const x = (((f.x % (w * 2)) + w * 2) % (w * 2)) - w;
        const g = ctx.createLinearGradient(0, f.y - f.h / 2, 0, f.y + f.h / 2);
        g.addColorStop(0, 'rgba(235,240,250,0)'); g.addColorStop(0.5, 'rgba(235,240,250,0.22)'); g.addColorStop(1, 'rgba(235,240,250,0)');
        ctx.fillStyle = g; ctx.fillRect(x, f.y - f.h / 2, w * 2, f.h);
      }
    }
    if (p.rain) {
      ctx.strokeStyle = 'rgba(205,228,245,1)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
      const wind = this.heavy ? -70 : -35;
      for (const d of p.rain) { ctx.globalAlpha = d.o; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + (wind / d.vy) * d.l, d.y + d.l); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    if (p.snow) {
      ctx.fillStyle = '#ffffff';
      for (const f of p.snow) { ctx.globalAlpha = f.o; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(235,230,255,${this.flash * 0.35})`; ctx.fillRect(0, 0, w, h);
      if (this.bolt && this.flash > 0.5) {
        ctx.strokeStyle = `rgba(255,255,255,${(this.flash - 0.5) * 2})`; ctx.lineWidth = 1.8; ctx.shadowColor = '#d9ccff'; ctx.shadowBlur = 12;
        ctx.beginPath(); this.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.shadowBlur = 0;
      }
    }
  }
}
