/* آرکبان — اسکریپت صفحهٔ دانلود اپ (/app) */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  requestAnimationFrame(() => document.body.classList.add('loaded'));

  /* ───────── ریبون پس‌زمینه (همان سبک صفحهٔ اصلی) ───────── */
  class Ribbon {
    constructor(canvas, variant) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.v = variant;
      this.t = variant === 'final' ? 40 : 0;
      this.visible = true;
      this.resize();
      new ResizeObserver(() => this.resize()).observe(canvas);
      new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; }).observe(canvas);
    }
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = this.c.clientWidth; this.h = this.c.clientHeight;
      this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }
    draw() {
      const { ctx, w, h } = this;
      if (!w || !h) return;
      const t = this.t;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const mobile = w < 700;
      const LINES = mobile ? 36 : 64;
      const SEG = mobile ? 60 : 110;
      const final = this.v === 'final';
      const cx = final ? w * 0.28 : w * (mobile ? 0.5 : 0.34);
      const cy = final ? h * 0.62 : h * 0.58;
      const sx = (final ? 0.55 : 0.52) * w;
      const sy = h * 0.56;
      const grad = ctx.createLinearGradient(cx - sx, 0, cx + sx, 0);
      grad.addColorStop(0, 'rgba(138,162,194,1)');
      grad.addColorStop(0.42, 'rgba(244,177,124,1)');
      grad.addColorStop(0.62, 'rgba(200,214,232,1)');
      grad.addColorStop(1, 'rgba(44,74,115,1)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1;
      for (let i = 0; i < LINES; i++) {
        const v = i / (LINES - 1);
        ctx.beginPath();
        for (let j = 0; j <= SEG; j++) {
          const u = j / SEG;
          const X = (u - 0.5) * 2.2;
          const width = 0.42 + 0.32 * Math.sin(u * 2.1 + t * 0.21);
          const Y = (v - 0.5) * width + 0.32 * Math.sin(u * 3.1 + t * 0.32 + v * 1.6) + 0.12 * Math.cos(u * 6.3 - t * 0.23 + v * 2.8);
          const Z = 0.85 * Math.cos(u * 2.3 + v * 1.25 + t * 0.18) + 0.45 * v;
          const p = 2.7 / (2.7 + Z);
          const x = cx + X * sx * p;
          const y = cy + Y * sy * p;
          if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.globalAlpha = 0.055 + Math.sin(v * Math.PI) * 0.14;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    tick(dt) {
      if (!this.visible) return;
      this.t += dt * 0.0005;
      this.draw();
    }
  }
  const ribbons = $$('[data-ribbon]').map((c) => new Ribbon(c, c.dataset.ribbon));
  if (!reduced) {
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(now - last, 50);
      last = now;
      ribbons.forEach((r) => r.tick(dt));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ───────── ظاهر شدن کارت‌ها ───────── */
  const io = new IntersectionObserver(
    (entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add('in');
      io.unobserve(e.target);
    }),
    { threshold: 0.12, rootMargin: '0px 0px -4% 0px' }
  );
  $$('.rv, .rv-scale').forEach((el) => io.observe(el));

  /* ───────── سربرگ و منوی موبایل ───────── */
  const nav = $('#nav');
  const nights = $$('[data-night]');
  let ticking = false;
  function updateNav() {
    ticking = false;
    const y = window.scrollY;
    nav.classList.toggle('scrolled', y > 20);
    const navY = nav.offsetHeight / 2;
    nav.classList.toggle('on-dark', nights.some((n) => {
      const r = n.getBoundingClientRect();
      return r.top <= navY && r.bottom >= navY;
    }));
  }
  window.addEventListener('scroll', () => {
    if (!ticking) { ticking = true; requestAnimationFrame(updateNav); }
  }, { passive: true });
  updateNav();

  const menuBtn = $('#menuBtn');
  const navLinks = $('#navLinks');
  menuBtn.addEventListener('click', () => {
    const open = navLinks.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  $$('a', navLinks).forEach((a) => a.addEventListener('click', () => {
    navLinks.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }));

  /* ───────── گالری تعاملی ۵ اسکرین‌شات واقعی ───────── */
  const shotBtns = $$('[data-shot-btn]');
  const shotImg = $('#shotImg');
  const shotTitle = $('#shotTitle');
  const shotSub = $('#shotSub');
  const shotDots = $$('#shotDots i');
  let curShot = 0;

  function showShot(idx) {
    curShot = (idx + shotBtns.length) % shotBtns.length;
    const btn = shotBtns[curShot];
    shotBtns.forEach((b, i) => b.setAttribute('aria-selected', String(i === curShot)));
    shotDots.forEach((d, i) => d.classList.toggle('on', i === curShot));
    const src = btn.dataset.src;
    if (shotImg.getAttribute('src') !== src) {
      shotImg.classList.add('fading');
      setTimeout(() => {
        shotImg.src = src;
        shotImg.alt = btn.dataset.title || '';
        shotImg.classList.remove('fading');
      }, reduced ? 0 : 120);
    }
    shotTitle.textContent = btn.dataset.title || '';
    shotSub.textContent = btn.dataset.sub || '';
  }

  shotBtns.forEach((b, i) => b.addEventListener('click', () => showShot(i)));
  $('#shotPrev')?.addEventListener('click', () => showShot(curShot - 1));
  $('#shotNext')?.addEventListener('click', () => showShot(curShot + 1));

  /* ───────── بررسی هوشمند وجود فایل APK پیش از شروع دانلود ───────── */
  $$('[data-apk-link]').forEach((link) => {
    link.addEventListener('click', async (e) => {
      e.preventDefault();
      const href = link.getAttribute('href');
      const fileName = link.getAttribute('download') || 'arcban.apk';
      const noteEl = link.dataset.note ? $(link.dataset.note) : null;
      if (noteEl) {
        noteEl.classList.remove('ok');
        noteEl.textContent = 'در حال بررسی فایل نصبی…';
      }
      try {
        const res = await fetch(href, { method: 'HEAD', cache: 'no-store' });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        // اگر سرور واقعی فایل APK را برگرداند (نه fallback HTML صفحهٔ اصلی)
        if (res.ok && !ct.includes('text/html')) {
          if (noteEl) {
            noteEl.classList.add('ok');
            noteEl.textContent = 'دانلود فایل نصبی آغاز شد.';
          }
          const a = document.createElement('a');
          a.href = href;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          return;
        }
      } catch {
        // خطای شبکه یا نبود فایل
      }
      if (noteEl) {
        noteEl.classList.remove('ok');
        noteEl.textContent = 'فایل نصبی این نسخه به‌زودی بارگذاری می‌شود؛ به‌محض انتشار از همین دکمه قابل دریافت است.';
      }
    });
  });
})();
