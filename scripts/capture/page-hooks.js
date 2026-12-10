// بيتحقن بالصفحة قبل ما تشتغل (?capture=1): زمن افتراضي بدل الزمن الحقيقي، عشان كل إطار بالفيديو بالموعد الصح.
// مؤقتات (setTimeout/setInterval) + حركات CSS (document.getAnimations) + المشهد (app.step) كلها بتتقدم بنفس الخطوة.
(() => {
  let vt = 0; // مللي ثانية افتراضية
  let seq = 1;
  const timers = new Map();
  const realSetTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms = 0, ...args) => {
    const id = seq++;
    timers.set(id, { at: vt + Math.max(0, Number(ms) || 0), fn, args, every: 0 });
    return id;
  };
  window.setInterval = (fn, ms = 0, ...args) => {
    const id = seq++;
    const every = Math.max(1, Number(ms) || 1);
    timers.set(id, { at: vt + every, fn, args, every });
    return id;
  };
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);

  const adopted = new WeakMap();
  const ghosts = [];

  function stepAnimations(dt) {
    for (const a of document.getAnimations()) {
      let rec = adopted.get(a);
      if (!rec) {
        rec = { start: vt - dt, wasRunning: false };
        adopted.set(a, rec);
      }
      // حركة CSS موقوفة بالتصميم (مثلاً القمر وهو مطفي): ما تتقدم
      let paused = false;
      if (typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation && a.effect && a.effect.target) {
        const st = getComputedStyle(a.effect.target, a.effect.pseudoElement);
        const names = st.animationName.split(',').map((s) => s.trim());
        const i = Math.max(0, names.indexOf(a.animationName));
        paused = (st.animationPlayState.split(',')[i] || st.animationPlayState).trim() === 'paused';
      }
      if (paused) {
        rec.start += dt;
        if (a.playState !== 'paused') a.pause();
        a.currentTime = vt - rec.start;
        continue;
      }
      if (a.playState === 'running' || a.playState === 'paused') {
        a.pause();
        a.currentTime = vt - rec.start;
      }
    }
  }

  window.__cap = {
    get now() {
      return vt;
    },
    /** تقدّم الزمن dt مللي ثانية: مؤقتات، حركات CSS، ثم المشهد. */
    advance(dt) {
      vt += dt;
      for (;;) {
        let due = null;
        for (const [id, t] of timers) if (t.at <= vt && (!due || t.at < due[1].at)) due = [id, t];
        if (!due) break;
        const [id, t] = due;
        if (t.every) t.at += t.every;
        else timers.delete(id);
        try {
          t.fn(...t.args);
        } catch (e) {
          console.error('timer error', e);
        }
      }
      stepAnimations(dt);
      window.__app.step(dt / 1000);
      // دليل اللمس
      for (const g of ghosts) g.update(dt);
    },
    /** إصبع افتراضي بالفيديو: بيتحرك ويضغط. */
    ghost(i) {
      if (ghosts[i]) return ghosts[i].api;
      const el = document.createElement('div');
      el.className = 'ghost';
      el.style.cssText = 'position:fixed;left:0;top:0;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;pointer-events:none;z-index:99;opacity:0;background:radial-gradient(circle,rgba(255,255,255,.55) 0 30%,rgba(120,220,255,.28) 55%,rgba(120,220,255,0) 72%);box-shadow:0 0 22px rgba(120,220,255,.55);will-change:transform,opacity';
      document.body.append(el);
      const st = { x: 0, y: 0, tx: 0, ty: 0, k: 0.28, press: 0, pressT: 0, vis: 0, visT: 0 };
      const g = {
        update(dt) {
          const a = 1 - Math.pow(1 - st.k, dt / 33.333);
          st.x += (st.tx - st.x) * a;
          st.y += (st.ty - st.y) * a;
          st.press += (st.pressT - st.press) * (1 - Math.pow(0.6, dt / 33.333));
          st.vis += (st.visT - st.vis) * (1 - Math.pow(0.7, dt / 33.333));
          el.style.opacity = String(st.vis);
          el.style.transform = `translate(${st.x}px,${st.y}px) scale(${1 - 0.28 * st.press})`;
        },
        api: {
          jump(x, y) {
            st.x = st.tx = x;
            st.y = st.ty = y;
          },
          to(x, y, k = 0.28) {
            st.tx = x;
            st.ty = y;
            st.k = k;
          },
          press(v) {
            st.pressT = v ? 1 : 0;
          },
          show(v) {
            st.visT = v ? 1 : 0;
          },
          pos() {
            return [st.x, st.y];
          },
        },
      };
      ghosts[i] = g;
      return g.api;
    },
  };
  void realSetTimeout;
})();
