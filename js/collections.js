/**
 * Work Collections
 * Adds two new ways to explore work inside the Work view, next to the
 * existing IG-carousel spiral / grid:
 *
 *   Lead Magnets  — a 3D pile of books. Hover pulls a book out; clicking
 *                   flies it to the centre, swings the cover open and hands
 *                   the pages to the WebGL paper inspector (same paper wave,
 *                   hover morph and page-curl as the spiral's zoom view).
 *   Emails        — a gallery wall of hanging posters that swing with the
 *                   cursor and the wall's motion. Clicking one zooms it into
 *                   the paper inspector.
 *
 * Data comes from js/collections-data.js (window.leadMagnets, window.emailCampaigns).
 */
(function () {
  'use strict';

  const BOOKS = window.leadMagnets || [];
  const EMAILS = window.emailCampaigns || [];
  const CAROUSELS = window.portfolioProjects || [];

  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  // Deterministic "random" numbers so the pile looks the same on every visit.
  const seeded = (i, k) => {
    const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };

  const sound = (name, ...args) => {
    const s = window.portfolioSound;
    if (s && typeof s[name] === 'function') s[name](...args);
  };

  const shortMonth = (month) => {
    const [m, y] = String(month).split(' ');
    return `${(m || '').slice(0, 3).toUpperCase()} ${y || ''}`.trim();
  };

  // 3D transform used for every hero keyframe (same function list = smooth interpolation).
  const T = (x, y, z, s, rx, rz) =>
    `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) scale(${s.toFixed(4)}) rotateX(${rx.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;

  // Web Animations helper: animates, keeps the end state as inline style, resolves when done.
  function play(el, frames, opts) {
    const options = Object.assign({ fill: 'forwards' }, opts, reduceMotion ? { duration: 1, delay: 0 } : {});
    const anim = el.animate(frames, options);
    return anim.finished
      .then(() => {
        try { anim.commitStyles(); } catch (e) { /* element hidden: nothing to commit */ }
        anim.cancel();
      })
      .catch(() => {});
  }

  function loadImg(img, src) {
    return new Promise((resolve) => {
      if (img.getAttribute('src') === src && img.complete && img.naturalWidth) {
        resolve();
        return;
      }
      img.onload = img.onerror = () => resolve();
      img.src = src;
    });
  }

  function preload(src) {
    const im = new Image();
    im.decoding = 'async';
    im.src = src;
  }

  /* ------------------------------------------------------------------------
     Reader: DOM hero animation + hand-off to the WebGL paper inspector
     ------------------------------------------------------------------------ */
  class Reader {
    constructor() {
      this.stage = document.getElementById('reader-stage');
      this.hud = document.getElementById('reader-hud');
      this.busy = false;
      this.token = 0;
      if (!this.stage || !this.hud) return;

      this.backdrop = this.stage.querySelector('.reader-backdrop');
      this.hero = this.stage.querySelector('.reader-hero');
      this.pageImg = this.stage.querySelector('.rh-page img');
      this.pageShade = this.stage.querySelector('.rh-page-shade');
      this.cover = this.stage.querySelector('.rh-cover');
      this.coverFront = this.stage.querySelector('.rh-cover-front');
      this.coverBack = this.stage.querySelector('.rh-cover-back');
      this.coverImg = this.stage.querySelector('.rh-cover-front img');

      this.hudName = this.hud.querySelector('[data-hud-name]');
      this.hudMeta = this.hud.querySelector('[data-hud-meta]');
      this.hudCount = this.hud.querySelector('[data-hud-count]');
      this.hudProgress = this.hud.querySelector('[data-hud-progress]');

      // HUD buttons drive either the long-email reader or the paper inspector (books).
      this.hud.querySelector('[data-hud-close]').addEventListener('click', () => {
        if (this.emailOpen) this.closeEmail();
        else if (this.pi) this.pi.close();
      });
      this.hud.querySelector('[data-hud-prev]').addEventListener('click', () => {
        if (this.emailOpen) this.scrollEmail(-1);
        else if (this.pi) this.pi.startPageTurn(-1.0);
      });
      this.hud.querySelector('[data-hud-next]').addEventListener('click', () => {
        if (this.emailOpen) this.scrollEmail(1);
        else if (this.pi) this.pi.startPageTurn(1.0);
      });

      this.bindEmailReader();
    }

    get pi() {
      return window.paperInspector || null;
    }

    get ready() {
      return !!(this.stage && this.hud && this.pi && this.pi.camera);
    }

    get emailReady() {
      return !!(this.stage && this.hud && this.er);
    }

    /** Screen rectangle of the paper sheet inside the WebGL inspector. */
    rect() {
      const pi = this.pi;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const aspect = vw / vh;
      // Mirrors PaperInspector.updateCameraDistance()
      const z = aspect < 0.75 ? 21.5 : (aspect < 1.2 ? 18.5 : 16.5);
      const fov = (pi && pi.camera ? pi.camera.fov : 40) * Math.PI / 180;
      const visibleH = 2 * z * Math.tan(fov / 2);
      const h = vh * ((pi && pi.cardHeight) || 11.4) / visibleH;
      const w = vh * ((pi && pi.cardWidth) || 8.6) / visibleH;
      return { left: (vw - w) / 2, top: (vh - h) / 2, width: w, height: h };
    }

    placeHero(R) {
      const s = this.hero.style;
      s.left = `${R.left}px`;
      s.top = `${R.top}px`;
      s.width = `${R.width}px`;
      s.height = `${R.height}px`;
    }

    activate(flat) {
      this.stage.classList.toggle('is-flat', !!flat);
      this.stage.classList.add('is-active');
      this.stage.setAttribute('aria-hidden', 'false');
    }

    deactivate() {
      this.stage.classList.remove('is-active');
      this.stage.setAttribute('aria-hidden', 'true');
    }

    warmTextures(pages) {
      const pi = this.pi;
      if (!pi || typeof pi.getTexture !== 'function') return;
      pages.forEach((src) => pi.getTexture(src));
    }

    showHud(name, meta) {
      this.hudName.textContent = name;
      this.hudMeta.textContent = meta;
      this.hud.classList.add('is-active');
      this.hud.setAttribute('aria-hidden', 'false');
    }

    updateHud(i, n) {
      this.hudCount.textContent = `Page ${i + 1} / ${n}`;
      this.hudProgress.style.width = `${((i + 1) / n) * 100}%`;
    }

    hideHud() {
      this.hud.classList.remove('is-active');
      this.hud.setAttribute('aria-hidden', 'true');
    }

    /** Opens the paper inspector on `items[index]`; resolves after the close animation. */
    handOff(items, index, info, onClose) {
      return new Promise((resolve) => {
        const pi = this.pi;
        const token = ++this.token;
        let fades = [];
        let fadeTimer = null;

        pi.open(items[index], items, { instant: true });
        pi.onPageChange = (i, n) => this.updateHud(i, n);
        pi.onClose = (i) => {
          // Closed early (before the fade finished): stop the fade so the close animation is visible.
          this.token++;
          clearTimeout(fadeTimer);
          fades.forEach((a) => a.cancel());
          this.hideHud();
          Promise.resolve(onClose(i)).then(resolve);
        };
        this.showHud(info.name, info.meta);
        this.updateHud(index, items.length);

        // Keep the DOM copy on top until the WebGL sheet has drawn, then fade it away.
        fadeTimer = setTimeout(() => {
          if (token !== this.token) return;
          const opts = { duration: reduceMotion ? 1 : 280, easing: 'ease-out', fill: 'forwards' };
          fades = [
            this.hero.animate([{ opacity: 1 }, { opacity: 0 }], opts),
            this.backdrop.animate([{ opacity: 1 }, { opacity: 0 }], opts)
          ];
          Promise.all(fades.map((a) => a.finished)).then(() => {
            if (token !== this.token) return;
            fades.forEach((a) => a.cancel());
            fades = [];
            this.hero.style.opacity = '0';
            this.backdrop.style.opacity = '0';
            this.deactivate();
          }).catch(() => {});
        }, reduceMotion ? 0 : 420);
      });
    }

    /* ---------------------------- Lead magnet book --------------------------- */

    /**
     * @param book      lead magnet data
     * @param measure   () => { rect, faceWidth, tiltX, rotZ } of the book's cover in the pile
     * @param onShown   called once the animated copy is on screen (hide the pile's book then)
     */
    async openBook(book, measure, onShown) {
      const R = this.rect();
      const vw = window.innerWidth;
      // Open-spread scale: both pages must fit side by side.
      const s = clamp((vw * 0.92) / (2 * R.width), 0.38, 0.8);
      const shift = (R.width * s) / 2;

      const startFrom = (m) => {
        const cx = R.left + R.width / 2;
        const cy = R.top + R.height / 2;
        const fx = m.rect.left + m.rect.width / 2;
        const fy = m.rect.top + m.rect.height / 2;
        return T(fx - cx, fy - cy, 0, m.faceWidth / R.width, m.tiltX, m.rotZ);
      };

      const m = measure();
      const start = startFrom(m);
      const fx = m.rect.left + m.rect.width / 2 - (R.left + R.width / 2);
      const fy = m.rect.top + m.rect.height / 2 - (R.top + R.height / 2);
      const k = m.faceWidth / R.width;
      const mid = T(fx * 0.3 + shift * 0.6, fy * 0.3 - 50, 170, (k + s) / 2, m.tiltX * 0.3, m.rotZ * 0.22);
      const open = T(shift, 0, 0, s, 0, 0);
      const flat = T(0, 0, 0, 1, 0, 0);

      this.warmTextures(book.pages.slice(0, 4));
      this.stage.style.setProperty('--c', book.color);
      this.placeHero(R);
      await Promise.all([loadImg(this.coverImg, book.cover), loadImg(this.pageImg, book.pages[1] || book.pages[0])]);

      // Reset to a closed book lying where the pile's book is.
      this.cover.style.transform = 'rotateY(0deg)';
      this.coverFront.style.opacity = '1';
      this.coverBack.style.opacity = '1';
      this.pageShade.style.opacity = '0';
      this.hero.style.opacity = '1';
      this.hero.style.transform = start;
      this.backdrop.style.opacity = '0';
      this.activate(false);
      await nextFrame();
      if (onShown) onShown();

      // 1. Lift the book off the pile and stand it up, spine at screen centre.
      sound('playSwoosh');
      await Promise.all([
        play(this.hero, [{ transform: start }, { transform: mid, offset: 0.5 }, { transform: open }],
          { duration: 980, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }),
        play(this.backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 720, easing: 'ease-out' })
      ]);

      // 2. Swing the cover open.
      sound('playPageFlip');
      await Promise.all([
        play(this.cover, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-178deg)' }],
          { duration: 1050, easing: 'cubic-bezier(0.55, 0.06, 0.25, 1)' }),
        play(this.pageShade, [{ opacity: 0.75 }, { opacity: 0 }], { duration: 1050, easing: 'ease-in' })
      ]);

      // 3. Slide the first inside page to the centre while the cover fades.
      await Promise.all([
        play(this.hero, [{ transform: open }, { transform: flat }], { duration: 640, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }),
        play(this.coverBack, [{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'ease-out' })
      ]);
      this.coverFront.style.opacity = '0';

      // 4. Hand the pages to the WebGL paper inspector, starting on page 2.
      const items = book.pages.map((src, i) => ({ id: `${book.id}-p${i + 1}`, image: src }));
      const startIndex = Math.min(1, items.length - 1);
      return this.handOff(items, startIndex, { name: book.title, meta: `${book.month} · Lead magnet` }, async (index) => {
        const page = book.pages[Math.max(1, index)] || book.pages[0];
        await loadImg(this.pageImg, page);
        const back = startFrom(measure());

        this.cover.style.transform = 'rotateY(-178deg)';
        this.coverFront.style.opacity = '1';
        this.coverBack.style.opacity = '0';
        this.pageShade.style.opacity = '0';
        this.hero.style.transform = flat;
        this.hero.style.opacity = '1';
        this.backdrop.style.opacity = '1';
        this.activate(false);

        // Reverse: shrink to the spread, close the cover, drop the book back on the pile.
        await Promise.all([
          play(this.hero, [{ transform: flat }, { transform: open }], { duration: 520, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }),
          play(this.coverBack, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' })
        ]);
        sound('playPageFlip');
        await Promise.all([
          play(this.cover, [{ transform: 'rotateY(-178deg)' }, { transform: 'rotateY(0deg)' }],
            { duration: 820, easing: 'cubic-bezier(0.55, 0.06, 0.25, 1)' }),
          play(this.pageShade, [{ opacity: 0 }, { opacity: 0.75 }], { duration: 820, easing: 'ease-in' })
        ]);
        await Promise.all([
          play(this.hero, [{ transform: open }, { transform: back }], { duration: 760, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' }),
          play(this.backdrop, [{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-in' })
        ]);
        this.deactivate();
      });
    }

    /* ------------------------------ Long email ------------------------------- */

    /** Screen rectangle of the top of the email sheet inside the email reader. */
    emailRect() {
      const vw = window.innerWidth;
      const W = Math.min(720, vw * 0.92);
      const top = vw < 768 ? 72 : 86;
      return { left: (vw - W) / 2, top, width: W, height: W / 0.773 };
    }

    /**
     * Poster flies off the wall and becomes the top of one long, connected email
     * on a scrollable paper sheet.
     * @param email    email campaign data (uses email.long — all pages stitched together)
     * @param measure  () => { rect, width, rotZ } of the poster frame on the wall
     * @param onShown  called once the animated copy is on screen (hide the wall's poster then)
     */
    async openEmail(email, measure, onShown) {
      const er = this.er;
      const R = this.emailRect();
      const startFrom = (m) => {
        const fx = m.rect.left + m.rect.width / 2 - (R.left + R.width / 2);
        const fy = m.rect.top + m.rect.height / 2 - (R.top + R.height / 2);
        return T(fx, fy, 0, m.width / R.width, 0, m.rotZ);
      };

      const m = measure();
      const start = startFrom(m);
      const fx = m.rect.left + m.rect.width / 2 - (R.left + R.width / 2);
      const fy = m.rect.top + m.rect.height / 2 - (R.top + R.height / 2);
      const k = m.width / R.width;
      const mid = T(fx * 0.35, fy * 0.35 - 30, 150, (k + 1) / 2 * 0.92, -8, m.rotZ * 0.3);
      const flat = T(0, 0, 0, 1, 0, 0);
      const src = email.long || email.pages[0];

      this.placeHero(R);
      this.pageImg.style.objectPosition = 'top center';
      await Promise.all([loadImg(this.pageImg, src), loadImg(er.img, src)]);

      this.pageShade.style.opacity = '0';
      this.hero.style.opacity = '1';
      this.hero.style.transform = start;
      this.backdrop.style.opacity = '0';
      this.activate(true);
      await nextFrame();
      if (onShown) onShown();

      // Lift the poster off the wall and bring it forward, tilting like paper.
      sound('playSwoosh');
      await Promise.all([
        play(this.hero, [{ transform: start }, { transform: mid, offset: 0.55 }, { transform: flat }],
          { duration: 900, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' }),
        play(this.backdrop, [{ opacity: 0 }, { opacity: 1 }], { duration: 650, easing: 'ease-out' })
      ]);

      // Swap to the real scrollable sheet (same size and position, so the switch is invisible).
      er.root.style.setProperty('--er-w', `${R.width}px`);
      er.root.style.setProperty('--er-top', `${R.top}px`);
      er.scroll.scrollTop = 0;
      er.root.classList.add('is-active');
      er.root.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      this.emailOpen = true;
      this.emailMeasure = measure;
      this.emailData = email;
      this.showHud(`Email ${email.number}`, `${email.month} · Email campaign · ${email.client}`);
      this.hud.classList.add('is-scroll');
      this.updateEmailHud();
      sound('playModalOpen');
      await nextFrame();
      this.deactivate();
      er.scroll.focus({ preventScroll: true });
      this.startEmailLoop();

      return new Promise((resolve) => { this.emailResolve = resolve; });
    }

    updateEmailHud() {
      const sc = this.er.scroll;
      const max = Math.max(1, sc.scrollHeight - sc.clientHeight);
      const pct = Math.round(clamp(sc.scrollTop / max, 0, 1) * 100);
      this.hudCount.textContent = pct >= 99 ? 'End of email' : `Scroll to read · ${pct}%`;
      this.hudProgress.style.width = `${Math.max(2, pct)}%`;
    }

    scrollEmail(dir) {
      const sc = this.er.scroll;
      sc.scrollBy({ top: dir * sc.clientHeight * 0.8, behavior: reduceMotion ? 'auto' : 'smooth' });
    }

    /** Paper feel: the sheet flexes with scroll speed and tilts slightly towards the cursor. */
    startEmailLoop() {
      const er = this.er;
      let last = er.scroll.scrollTop;
      let bend = 0;
      let tx = 0;
      let ty = 0;
      const loop = () => {
        if (!this.emailOpen) return;
        this.emailRaf = requestAnimationFrame(loop);
        const st = er.scroll.scrollTop;
        const vel = st - last;
        last = st;
        bend += (clamp(vel * 0.09, -4, 4) - bend) * 0.14;
        tx += ((this.emailTilt ? this.emailTilt.x : 0) - tx) * 0.1;
        ty += ((this.emailTilt ? this.emailTilt.y : 0) - ty) * 0.1;
        // Pivot at the middle of the screen so only the visible part of the long sheet moves.
        const originY = st + er.scroll.clientHeight / 2 - er.sheet.offsetTop;
        er.sheet.style.transformOrigin = `50% ${originY.toFixed(0)}px`;
        er.sheet.style.transform = `perspective(1600px) rotateX(${(bend + tx).toFixed(3)}deg) rotateY(${ty.toFixed(3)}deg)`;
      };
      cancelAnimationFrame(this.emailRaf);
      this.emailRaf = requestAnimationFrame(loop);
    }

    async closeEmail() {
      if (!this.emailOpen || this.emailClosing) return;
      this.emailClosing = true;
      const er = this.er;
      const email = this.emailData;
      this.hideHud();
      this.hud.classList.remove('is-scroll');
      sound('playModalClose');

      // Roll back to the top so the sheet matches the poster again.
      await this.tweenScroll(er.scroll, 0, 420);

      const back = (() => {
        const m = this.emailMeasure();
        const R = this.emailRect();
        const fx = m.rect.left + m.rect.width / 2 - (R.left + R.width / 2);
        const fy = m.rect.top + m.rect.height / 2 - (R.top + R.height / 2);
        return T(fx, fy, 0, m.width / R.width, 0, m.rotZ);
      })();
      const flat = T(0, 0, 0, 1, 0, 0);

      this.placeHero(this.emailRect());
      this.hero.style.transform = flat;
      this.hero.style.opacity = '1';
      this.backdrop.style.opacity = '1';
      this.activate(true);
      this.endEmail();

      await Promise.all([
        play(this.hero, [{ transform: flat }, { transform: back }], { duration: 760, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' }),
        play(this.backdrop, [{ opacity: 1 }, { opacity: 0 }], { duration: 680, easing: 'ease-in' })
      ]);
      this.deactivate();
      this.pageImg.style.objectPosition = '';
      this.emailClosing = false;
      const done = this.emailResolve;
      this.emailResolve = null;
      if (done) done(email);
    }

    /** Hide the email reader immediately (also used when leaving the Work view). */
    endEmail() {
      const er = this.er;
      this.emailOpen = false;
      this.emailTilt = null;
      cancelAnimationFrame(this.emailRaf);
      er.root.classList.remove('is-active');
      er.root.setAttribute('aria-hidden', 'true');
      er.sheet.style.transform = '';
      document.body.style.overflow = '';
    }

    forceCloseEmail() {
      if (!this.emailOpen) return;
      this.hideHud();
      this.hud.classList.remove('is-scroll');
      this.endEmail();
      this.deactivate();
      this.pageImg.style.objectPosition = '';
      const done = this.emailResolve;
      this.emailResolve = null;
      if (done) done();
    }

    tweenScroll(el, to, ms) {
      return new Promise((resolve) => {
        const from = el.scrollTop;
        if (reduceMotion || Math.abs(from - to) < 2) {
          el.scrollTop = to;
          resolve();
          return;
        }
        const dur = Math.min(ms, 120 + Math.abs(from - to) * 0.12);
        const t0 = performance.now();
        const step = (now) => {
          const t = clamp((now - t0) / dur, 0, 1);
          const e = 1 - Math.pow(1 - t, 3);
          el.scrollTop = from + (to - from) * e;
          if (t < 1) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
    }

    bindEmailReader() {
      const root = document.getElementById('email-reader');
      if (!root) return;
      this.er = {
        root,
        scroll: root.querySelector('[data-er-scroll]'),
        sheet: root.querySelector('[data-er-sheet]'),
        img: root.querySelector('[data-er-img]')
      };
      const er = this.er;
      this.emailOpen = false;

      er.scroll.addEventListener('scroll', () => { if (this.emailOpen) this.updateEmailHud(); }, { passive: true });

      // Click on the dimmed area (not the sheet) closes the email.
      er.scroll.addEventListener('click', (e) => {
        if (this.emailOpen && !er.sheet.contains(e.target)) this.closeEmail();
      });

      er.sheet.addEventListener('pointermove', (e) => {
        if (!this.emailOpen) return;
        const r = er.sheet.getBoundingClientRect();
        const vh = window.innerHeight;
        const nx = clamp((e.clientX - r.left) / r.width, 0, 1);
        const ny = clamp(e.clientY / vh, 0, 1);
        this.emailTilt = { x: (0.5 - ny) * 1.6, y: (nx - 0.5) * 2.4 };
        er.sheet.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
        er.sheet.style.setProperty('--my', `${(e.clientY - r.top).toFixed(0)}px`);
      });
      er.sheet.addEventListener('pointerleave', () => { this.emailTilt = null; });

      window.addEventListener('keydown', (e) => {
        if (!this.emailOpen) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          this.closeEmail();
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     Lead Magnets: 3D pile of books
     ------------------------------------------------------------------------ */
  const BOOK_W = 260; // cover width in px (height follows the 1545 x 1999 page ratio)
  const STACK_TILT_X = 56;
  const STACK_TILT_Z = -14;

  class BookPile {
    constructor(ctrl) {
      this.ctrl = ctrl;
      this.root = document.getElementById('books-view');
      this.books = [];
      this.busy = false;
      this.scale = 1;
      this.pz = 0;
      this.px = 0;
      this.previewId = null;
      if (!this.root || BOOKS.length === 0) return;

      this.wrap = this.root.querySelector('[data-pile-wrap]');
      this.stage = this.root.querySelector('[data-pile-stage]');
      this.stack = this.root.querySelector('[data-stack]');
      this.list = this.root.querySelector('[data-books-list]');
      this.preview = this.root.querySelector('[data-preview]');
      this.previewImg = this.root.querySelector('[data-preview-img]');
      this.previewMonth = this.root.querySelector('[data-preview-month]');
      this.previewTitle = this.root.querySelector('[data-preview-title]');
      this.previewMeta = this.root.querySelector('[data-preview-meta]');

      this.build();
      this.bind();
      window.addEventListener('resize', () => this.fit());
    }

    build() {
      // Bottom of the pile = oldest guide, top = newest.
      let z = 0;
      BOOKS.forEach((b, i) => {
        const t = Math.round(16 + b.pages.length * 0.42);
        z += t;
        const isTop = i === BOOKS.length - 1;
        const rz = -90 + (isTop ? -2 : (seeded(i, 0) - 0.5) * 14);
        const jx = isTop ? 0 : (seeded(i, 1) - 0.5) * 26;
        const jy = isTop ? 0 : (seeded(i, 2) - 0.5) * 20;

        const el = document.createElement('div');
        el.className = 'lm-book';
        el.dataset.id = b.id;
        el.setAttribute('data-cursor', 'OPEN BOOK');
        el.setAttribute('aria-hidden', 'true');
        el.style.cssText = `--t:${t}px;--c:${b.color};--z:${z}px;--rz:${rz.toFixed(2)}deg;--jx:${jx.toFixed(1)}px;--jy:${jy.toFixed(1)}px;--i:${i};`;
        el.innerHTML = `
          <div class="lm-face lm-top" style="background-image:url('${encodeURI(b.coverThumb)}')"></div>
          <div class="lm-face lm-bottom"></div>
          <div class="lm-face lm-spine">
            <span class="lm-spine-title">${esc(b.title)}</span>
            <span class="lm-spine-month">${esc(shortMonth(b.month))}</span>
          </div>
          <div class="lm-face lm-fore"></div>
          <div class="lm-face lm-head"></div>
          <div class="lm-face lm-tail"></div>`;
        this.stack.appendChild(el);
        this.books.push({ data: b, el, rz });
        z += 2;

        // Side list (newest first)
        const li = document.createElement('li');
        li.innerHTML = `
          <button type="button" class="lm-list-btn" data-id="${esc(b.id)}" data-cursor="OPEN BOOK" style="--c:${b.color}">
            <span class="lm-swatch"></span>
            <span class="lm-list-month">${esc(shortMonth(b.month).split(' ')[0])}</span>
            <span class="lm-list-title">${esc(b.title)}</span>
            <span class="lm-list-pages">${b.pages.length} pp</span>
          </button>`;
        this.list.insertBefore(li, this.list.firstChild);
      });

      const newest = BOOKS[BOOKS.length - 1];
      if (newest) this.showPreview(newest);
    }

    bind() {
      this.stack.addEventListener('pointerover', (e) => {
        const el = e.target.closest('.lm-book');
        if (el) this.setHover(el.dataset.id);
      });
      this.stack.addEventListener('pointerleave', () => this.setHover(null));
      this.stack.addEventListener('click', (e) => {
        const el = e.target.closest('.lm-book');
        if (el) this.open(el.dataset.id);
      });

      this.list.addEventListener('pointerover', (e) => {
        const btn = e.target.closest('.lm-list-btn');
        if (btn) this.setHover(btn.dataset.id);
      });
      this.list.addEventListener('pointerleave', () => this.setHover(null));
      this.list.addEventListener('focusin', (e) => {
        const btn = e.target.closest('.lm-list-btn');
        if (btn) this.setHover(btn.dataset.id);
      });
      this.list.addEventListener('click', (e) => {
        const btn = e.target.closest('.lm-list-btn');
        if (btn) this.open(btn.dataset.id);
      });

      // Gentle parallax: the pile turns a little towards the cursor.
      this.wrap.addEventListener('pointermove', (e) => {
        if (this.busy) return;
        const r = this.wrap.getBoundingClientRect();
        const nx = (e.clientX - (r.left + r.width / 2)) / r.width;
        const ny = (e.clientY - (r.top + r.height / 2)) / r.height;
        this.pz = clamp(nx * 10, -6, 6);
        this.px = clamp(-ny * 8, -5, 5);
        this.stack.style.setProperty('--pz', `${this.pz.toFixed(2)}deg`);
        this.stack.style.setProperty('--px', `${this.px.toFixed(2)}deg`);
      });
      this.wrap.addEventListener('pointerleave', () => {
        if (this.busy) return;
        this.pz = 0;
        this.px = 0;
        this.stack.style.setProperty('--pz', '0deg');
        this.stack.style.setProperty('--px', '0deg');
      });
    }

    fit() {
      if (!this.wrap) return;
      const w = this.wrap.clientWidth;
      const h = this.wrap.clientHeight;
      if (!w || !h) return;
      this.scale = clamp(Math.min(w / 560, h / 560), 0.45, 1.3);
      this.stage.style.setProperty('--pile-scale', this.scale.toFixed(3));
    }

    enter() {
      if (!this.stack) return;
      this.fit();
      // Replay the drop-in every time the pile is shown.
      this.stack.classList.add('is-reset');
      this.stack.classList.remove('is-ready', 'is-entering');
      void this.stack.offsetWidth;
      this.stack.classList.remove('is-reset');
      this.stack.classList.add('is-entering');
      requestAnimationFrame(() => requestAnimationFrame(() => this.stack.classList.add('is-ready')));
      clearTimeout(this.enterTimer);
      this.enterTimer = setTimeout(() => this.stack.classList.remove('is-entering'), 85 * BOOKS.length + 1100);
      setTimeout(() => sound('playSnapLock'), reduceMotion ? 0 : 85 * BOOKS.length + 500);
    }

    setHover(id) {
      if (this.busy) return;
      this.books.forEach((b) => b.el.classList.toggle('is-hover', b.data.id === id));
      this.list.querySelectorAll('.lm-list-btn').forEach((btn) => btn.classList.toggle('is-hover', btn.dataset.id === id));
      if (id) {
        const book = BOOKS.find((b) => b.id === id);
        if (book) {
          this.showPreview(book);
          preload(book.cover);
          if (book.pages[1]) preload(book.pages[1]);
        }
      }
    }

    showPreview(book) {
      if (!this.preview || this.previewId === book.id) return;
      this.previewId = book.id;
      this.preview.classList.add('is-swapping');
      this.previewImg.onload = () => this.preview.classList.remove('is-swapping');
      this.previewImg.src = book.coverThumb;
      this.previewImg.alt = `${book.title} cover`;
      this.previewMonth.textContent = `${book.month} · ${book.kind}`;
      this.previewTitle.textContent = book.title;
      this.previewMeta.textContent = `${book.pages.length} pages · ${book.client} · Click to open`;
    }

    measure(book) {
      const rect = book.el.querySelector('.lm-top').getBoundingClientRect();
      return {
        rect,
        faceWidth: BOOK_W * this.scale * 1.06,
        tiltX: STACK_TILT_X + this.px,
        rotZ: STACK_TILT_Z + this.pz + book.rz
      };
    }

    async open(id) {
      const reader = this.ctrl.reader;
      if (this.busy || reader.busy || !reader.ready) return;
      const book = this.books.find((b) => b.data.id === id);
      if (!book) return;

      this.busy = true;
      reader.busy = true;
      this.books.forEach((b) => b.el.classList.remove('is-hover'));
      book.el.classList.add('is-pulled');
      sound('playTick');
      await wait(430);

      try {
        await reader.openBook(book.data, () => this.measure(book), () => book.el.classList.add('is-away'));
      } finally {
        book.el.classList.remove('is-away');
        await nextFrame();
        book.el.classList.remove('is-pulled');
        this.busy = false;
        reader.busy = false;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Emails: hanging poster gallery
     ------------------------------------------------------------------------ */
  class PosterWall {
    constructor(ctrl) {
      this.ctrl = ctrl;
      this.root = document.getElementById('posters-view');
      this.posters = [];
      this.rooms = [];
      this.chips = [];
      this.x = 0;
      this.target = 0;
      this.max = 0;
      this.drag = null;
      this.active = false;
      this.busy = false;
      this.frame = 0;
      this.tick = this.tick.bind(this);
      if (!this.root || EMAILS.length === 0) return;

      this.viewport = this.root.querySelector('[data-wall]');
      this.track = this.root.querySelector('[data-track]');
      this.monthsNav = this.root.querySelector('[data-months]');
      this.progress = this.root.querySelector('[data-progress]');

      this.build();
      this.bind();
      window.addEventListener('resize', () => { if (this.active) this.layout(); });
    }

    build() {
      const months = [];
      EMAILS.forEach((e) => {
        let m = months.find((x) => x.month === e.month);
        if (!m) months.push((m = { month: e.month, items: [] }));
        m.items.push(e);
      });

      let k = 0;
      months.forEach((m, mi) => {
        const [name, year] = m.month.split(' ');
        const room = document.createElement('section');
        room.className = 'pw-room';
        room.dataset.month = m.month;
        room.innerHTML = `
          <div class="pw-placard">
            <span class="pw-placard-eyebrow">Campaign ${String(mi + 1).padStart(2, '0')}</span>
            <h3>${esc(name)}</h3>
            <p>${esc(year || '')} · ${m.items.length} emails<br>Fit Creative Co.</p>
          </div>`;

        m.items.forEach((e) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'pw-poster';
          btn.dataset.id = e.id;
          btn.setAttribute('data-cursor', 'READ EMAIL');
          btn.setAttribute('aria-label', `${m.month}, email ${e.number}, long email`);
          btn.style.setProperty('--k', String(k++));
          btn.style.setProperty('--ratio', String(e.ratio || 2.6));
          btn.innerHTML = `
            <span class="pw-pin"></span>
            <span class="pw-light"></span>
            <span class="pw-swing">
              <span class="pw-wire"></span>
              <span class="pw-frame">
                <img class="pw-long" src="${encodeURI(e.longThumb || e.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">
                <span class="pw-more" aria-hidden="true"></span>
              </span>
              <span class="pw-tag"><b>Email ${e.number}</b><span>Hover to scroll</span></span>
            </span>`;
          room.appendChild(btn);
          this.posters.push({
            data: e,
            el: btn,
            swing: btn.querySelector('.pw-swing'),
            frame: btn.querySelector('.pw-frame'),
            img: btn.querySelector('.pw-long'),
            a: 0, v: 0, push: 0,
            rx: 0, ry: 0, trx: 0, try: 0,
            base: (seeded(k, 3) - 0.5) * 1.6,
            last: ''
          });
        });

        this.track.appendChild(room);
        this.rooms.push({ month: m.month, el: room });

        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'pw-month-btn';
        chip.textContent = name.slice(0, 3);
        chip.title = m.month;
        chip.setAttribute('data-cursor', 'JUMP');
        chip.addEventListener('click', () => this.jumpTo(room));
        this.monthsNav.appendChild(chip);
        this.chips.push(chip);
      });
    }

    bind() {
      const vp = this.viewport;

      vp.addEventListener('wheel', (e) => {
        if (!this.active || this.busy) return;
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        this.target = clamp(this.target - d * 1.15, -this.max, 0);
        e.preventDefault();
      }, { passive: false });

      vp.addEventListener('pointerdown', (e) => {
        if (!this.active || this.busy || e.button > 0) return;
        this.drag = {
          x: e.clientX,
          t0: this.target,
          moved: false,
          poster: e.target.closest('.pw-poster'),
          lastX: e.clientX,
          lastT: performance.now(),
          vel: 0
        };
      });

      window.addEventListener('pointermove', (e) => {
        if (!this.active) return;
        const d = this.drag;
        if (d) {
          const dx = e.clientX - d.x;
          if (!d.moved && Math.abs(dx) > 6) {
            d.moved = true;
            vp.classList.add('is-dragging');
          }
          if (d.moved) {
            // Rubber band past the ends
            let t = d.t0 + dx;
            if (t > 0) t *= 0.3;
            else if (t < -this.max) t = -this.max + (t + this.max) * 0.3;
            this.target = t;
            const now = performance.now();
            d.vel = (e.clientX - d.lastX) / Math.max(1, now - d.lastT);
            d.lastX = e.clientX;
            d.lastT = now;
          }
          return;
        }

        // Cursor over a poster: a small push, a slight tilt, and the long email
        // scrolls inside the frame to follow the cursor (top of frame = start, bottom = end).
        const el = e.target && e.target.closest ? e.target.closest('.pw-poster') : null;
        this.posters.forEach((p) => {
          if (p.el === el) {
            const r = p.frame.getBoundingClientRect();
            const nx = clamp((e.clientX - r.left) / r.width, 0, 1);
            const ny = clamp((e.clientY - r.top) / r.height, 0, 1);
            p.trx = (0.5 - ny) * 4;
            p.try = (nx - 0.5) * 5;
            p.push += e.movementX || 0; // applied once per frame in tick()
            p.frame.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
            p.frame.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
            this.scrollPreview(p, clamp((ny - 0.12) / 0.76, 0, 1));
          } else if (p.trx || p.try || p.scrolled) {
            p.trx = 0;
            p.try = 0;
            this.scrollPreview(p, 0);
          }
        });
      });

      window.addEventListener('pointerup', () => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        vp.classList.remove('is-dragging');
        if (!d.moved) {
          if (d.poster) this.open(d.poster.dataset.id);
          return;
        }
        this.target = clamp(this.target + d.vel * 260, -this.max, 0);
      });

      // Keyboard: Enter/Space on a focused poster (mouse clicks are handled on pointerup)
      this.track.addEventListener('click', (e) => {
        if (e.detail !== 0) return;
        const el = e.target.closest('.pw-poster');
        if (el) this.open(el.dataset.id);
      });

      this.track.addEventListener('focusin', (e) => {
        const el = e.target.closest('.pw-poster');
        if (!el || !this.active) return;
        const left = el.offsetLeft; // relative to the track (rooms are not positioned)
        const vw = vp.clientWidth;
        if (left + this.target < 40 || left + el.offsetWidth + this.target > vw - 40) {
          this.target = clamp(-(left - vw / 2 + el.offsetWidth / 2), -this.max, 0);
        }
      });

      window.addEventListener('keydown', (e) => {
        if (!this.active || this.busy) return;
        const overlay = document.querySelector('.modal-overlay');
        if (overlay && overlay.classList.contains('modal-active')) return;
        const step = Math.max(260, vp.clientWidth * 0.45);
        if (e.key === 'ArrowRight') this.target = clamp(this.target - step, -this.max, 0);
        else if (e.key === 'ArrowLeft') this.target = clamp(this.target + step, -this.max, 0);
      });
    }

    layout() {
      // Frame height leaves room for the pin/wire above and the label below, plus swing clearance.
      const vh = this.viewport.clientHeight;
      const ph = clamp(vh - 34 - 44 - 36, 160, 560);
      this.root.style.setProperty('--ph', `${Math.round(ph)}px`);
      this.max = Math.max(0, this.track.offsetWidth - this.viewport.clientWidth);
      this.target = clamp(this.target, -this.max, 0);
    }

    /** Slide the long email inside its poster frame. t = 0 (top) … 1 (end of email). */
    scrollPreview(p, t) {
      const frameH = p.frame.clientHeight;
      const imgH = p.frame.clientWidth * (p.data.ratio || 2.6);
      const y = -Math.max(0, imgH - frameH) * t;
      p.img.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
      p.scrolled = t > 0;
    }

    jumpTo(room) {
      sound('playTick');
      this.target = clamp(-(room.offsetLeft - 44), -this.max, 0);
    }

    setActive(on) {
      if (!this.root || this.active === on) return;
      this.active = on;
      if (on) {
        this.layout();
        // Replay the hang-in: posters drop and swing into place.
        this.track.classList.remove('is-in');
        void this.track.offsetWidth;
        requestAnimationFrame(() => {
          this.layout();
          this.track.classList.add('is-in');
        });
        this.posters.forEach((p, i) => {
          p.a = (seeded(i, 7) - 0.5) * 8;
          p.v = 0;
        });
        if (!this.raf) this.raf = requestAnimationFrame(this.tick);
      } else {
        this.drag = null;
      }
    }

    tick() {
      if (!this.active) {
        this.raf = null;
        return;
      }
      this.raf = requestAnimationFrame(this.tick);

      if (!this.drag) this.target = clamp(this.target, -this.max, 0);
      const prev = this.x;
      this.x += (this.target - this.x) * (this.drag ? 0.35 : 0.1);
      if (Math.abs(this.target - this.x) < 0.05) this.x = this.target;
      const vel = this.x - prev;

      this.track.style.transform = `translate3d(${this.x.toFixed(2)}px, 0, 0)`;
      this.progress.style.width = `${this.max ? (-this.x / this.max) * 100 : 100}%`;

      // Pendulum physics: wall motion and the cursor nudge the posters, a spring pulls them back.
      // The angle is capped so posters never swing into each other or out of frame.
      for (const p of this.posters) {
        const push = clamp(p.push * 0.012, -0.35, 0.35);
        p.push = 0;
        p.v += -p.a * 0.03 - p.v * 0.07 + clamp(vel * 0.008, -0.3, 0.3) + push;
        p.a = clamp(p.a + p.v, -6, 6);
        if (Math.abs(p.a) === 6) p.v *= -0.3;
        p.rx += (p.trx - p.rx) * 0.12;
        p.ry += (p.try - p.ry) * 0.12;
        const tr = `perspective(900px) rotate(${(p.a + p.base).toFixed(3)}deg) rotateX(${p.rx.toFixed(2)}deg) rotateY(${p.ry.toFixed(2)}deg)`;
        if (tr !== p.last) {
          p.swing.style.transform = tr;
          p.last = tr;
        }
      }

      // Highlight the month currently in the middle of the wall
      if ((this.frame++ & 7) === 0) {
        const mid = -this.x + this.viewport.clientWidth / 2;
        let idx = 0;
        this.rooms.forEach((r, i) => { if (r.el.offsetLeft <= mid) idx = i; });
        this.chips.forEach((c, i) => c.classList.toggle('active', i === idx));
      }
    }

    async open(id) {
      const reader = this.ctrl.reader;
      if (this.busy || reader.busy || !reader.emailReady) return;
      const p = this.posters.find((x) => x.data.id === id);
      if (!p) return;

      this.busy = true;
      reader.busy = true;
      sound('playTick');
      const e = p.data;
      const measure = () => ({
        rect: p.frame.getBoundingClientRect(),
        width: p.frame.offsetWidth,
        rotZ: p.a + p.base
      });

      try {
        await reader.openEmail(e, measure, () => p.el.classList.add('is-away'));
      } finally {
        p.el.classList.remove('is-away');
        p.v += 0.5; // little swing as it is hung back up
        this.busy = false;
        reader.busy = false;
      }
    }
  }

  /* ------------------------------------------------------------------------
     Controller: dock + view integration
     ------------------------------------------------------------------------ */
  class WorkCollections {
    constructor(app) {
      this.app = app;
      this.view = document.getElementById('spiral-view');
      this.layers = {
        books: document.getElementById('books-view'),
        posters: document.getElementById('posters-view')
      };
      this.buttons = Array.from(document.querySelectorAll('.dock-btn[data-collection]'));
      this.current = 'carousels';
      if (this.view) this.view.dataset.collection = 'carousels';

      this.reader = new Reader();
      this.books = new BookPile(this);
      this.posters = new PosterWall(this);

      this.buttons.forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.show(b.dataset.collection);
        });
      });

      this.patchApp();
      this.updateCounts();
      this.warnIfOpenedFromFile();
    }

    /**
     * Browsers refuse to hand local image files to WebGL when the page itself is opened
     * from disk (file://), so the spiral and page-turner render black. Explain how to fix it.
     */
    warnIfOpenedFromFile() {
      if (location.protocol !== 'file:' || !this.view) return;
      const note = document.createElement('div');
      note.className = 'file-notice';
      note.setAttribute('role', 'status');
      note.innerHTML = `
        <strong>3D previews are blank because this page was opened as a file.</strong>
        <span>Double-click <code>Start Portfolio.bat</code> in the project folder (or open the hosted site) to see the artwork.</span>
        <button type="button" aria-label="Dismiss">×</button>`;
      note.querySelector('button').addEventListener('click', () => note.remove());
      this.view.appendChild(note);
    }

    show(name) {
      if (!['carousels', 'books', 'posters'].includes(name) || name === this.current) return;
      if (this.reader.busy) return;
      this.current = name;
      this.view.dataset.collection = name;

      this.buttons.forEach((b) => {
        const on = b.dataset.collection === name;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Object.keys(this.layers).forEach((key) => {
        const el = this.layers[key];
        if (!el) return;
        const on = key === name;
        el.classList.toggle('is-active', on);
        el.setAttribute('aria-hidden', on ? 'false' : 'true');
      });

      // The spiral only listens to wheel / drag / keys while carousels are showing.
      if (this.app.spiral) this.app.spiral.setActive(name === 'carousels' && this.app.currentView === 'spiral');
      this.posters.setActive(name === 'posters');
      if (name === 'books') this.books.enter();

      if (window.portfolioCursor && typeof window.portfolioCursor.resetPill === 'function') {
        window.portfolioCursor.resetPill();
      }
      sound('playMorphSweep');
    }

    /** Back to the carousel spiral without animation (used when leaving the Work view). */
    reset() {
      this.reader.forceCloseEmail();
      if (this.current === 'carousels') return;
      this.current = 'carousels';
      this.view.dataset.collection = 'carousels';
      this.buttons.forEach((b) => {
        const on = b.dataset.collection === 'carousels';
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      Object.keys(this.layers).forEach((key) => {
        const el = this.layers[key];
        if (!el) return;
        el.classList.remove('is-active');
        el.setAttribute('aria-hidden', 'true');
      });
      this.posters.setActive(false);
    }

    patchApp() {
      const app = this.app;
      const original = app.switchView.bind(app);
      app.switchView = (view) => {
        if (view !== 'spiral') this.reset();
        original(view);
      };
    }

    updateCounts() {
      const set = (sel, text) => {
        const el = document.querySelector(sel);
        if (el) el.textContent = text;
      };
      set('[data-count="carousels"]', String(CAROUSELS.length));
      set('[data-count="books"]', String(BOOKS.length));
      set('[data-count="posters"]', String(EMAILS.length));
      set('.work-count-badge span', `${CAROUSELS.length} CAROUSELS · ${BOOKS.length} GUIDES · ${EMAILS.length} EMAILS`);
      set('.spiral-counter-badge span', `ARCHIVE // ${CAROUSELS.length} WORKS`);
      set('[data-books-eyebrow]', `Lead magnets · ${BOOKS.length} guides`);
      set('[data-emails-eyebrow]', `Email campaigns · ${EMAILS.length} emails`);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    // main.js registers its DOMContentLoaded handler first, so the app exists here.
    if (!window.portfolioApp) return;
    window.workCollections = new WorkCollections(window.portfolioApp);
  });
})();
