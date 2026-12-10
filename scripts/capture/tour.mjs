// الجولة المصوّرة: بتمشي نفس مسارات المستخدم الحقيقي (قرصة، لمسة، مفاتيح) بإصبع افتراضي، وبتلتقط صور المستويات والمفاتيح.
export async function tour(h) {
  const { page, hold, snap, snapEl, target } = h;
  const E = (fn, arg) => page.evaluate(fn, arg);
  const portrait = target.portrait;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const settle = async (max = 9) => {
    for (let i = 0; i < max * h.fps; i++) {
      if (await E(() => window.__app.engine.nav.settled)) return;
      await hold(1 / h.fps);
    }
  };
  const finger = (i, fn, ...a) => E(([i, fn, a]) => window.__cap.ghost(i)[fn](...a), [i, fn, a]);
  const moveTo = async (x, y, secs = 0.32) => {
    await finger(0, 'show', true);
    await finger(0, 'to', x, y, 0.2);
    await hold(secs);
  };
  const press = async () => {
    await finger(0, 'press', true);
    await hold(0.1);
    await finger(0, 'press', false);
  };
  const liftFinger = async () => finger(0, 'show', false);
  const center = (sel) => E((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  const clickEl = async (sel, after = 0.4) => {
    const [x, y] = await center(sel);
    await moveTo(x, y, 0.32);
    await press();
    await E((sel) => document.querySelector(sel).click(), sel);
    await liftFinger();
    await hold(after);
  };
  const tapScreen = async (x, y) => {
    await moveTo(x, y, 0.38);
    await press();
    const r = await E(([x, y]) => { const a = window.__app; a.interact(); const r = a.engine.tapAt(x, y); a.afterTap(r); return r; }, [x, y]);
    await liftFinger();
    return r;
  };
  const anchor = (level, idx) => E(([l, i]) => window.__app.engine.anchorScreen(l, i), [level, idx]);
  const pinch = async (cx, cy, s0, s1, secs) => {
    const n = Math.round(secs * h.fps);
    await E(() => window.__app.interact());
    await finger(0, 'show', true);
    await finger(1, 'show', true);
    let prev = s0;
    for (let i = 1; i <= n; i++) {
      const t = ease(i / n);
      const s = s0 + (s1 - s0) * t;
      const ang = -0.9 + 0.5 * t;
      const dx = (Math.cos(ang) * s) / 2;
      const dy = (Math.sin(ang) * s) / 2;
      await E(([cx, cy, dx, dy, dD, tw]) => {
        const c = window.__cap;
        c.ghost(0).jump(cx - dx, cy - dy);
        c.ghost(1).jump(cx + dx, cy + dy);
        const e = window.__app.engine;
        e.zoomBy(dD, cx, cy);
        e.twist(tw);
      }, [cx, cy, dx, dy, Math.log(s / prev) * 1.25, -0.012]);
      prev = s;
      await hold(1 / h.fps);
    }
    await E(() => window.__app.engine.zoomEnd());
    await finger(0, 'show', false);
    await finger(1, 'show', false);
  };
  const drag = async (x0, y0, dx, dy, secs) => {
    const n = Math.round(secs * h.fps);
    await E(() => window.__app.interact());
    await finger(0, 'jump', x0, y0);
    await finger(0, 'show', true);
    await finger(0, 'press', true);
    await E(() => window.__app.engine.dragStart());
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n) - ease((i - 1) / n);
      await finger(0, 'jump', x0 + dx * ease(i / n), y0 + dy * ease(i / n));
      await E(([dx, dy, dt]) => window.__app.engine.dragMove(dx, dy, dt), [dx * k, dy * k, 1 / h.fps]);
      await hold(1 / h.fps);
    }
    await E(() => window.__app.engine.dragEnd());
    await finger(0, 'press', false);
    await finger(0, 'show', false);
  };
  const W = target.w;
  const H = target.h;
  const mid = [W / 2, H * 0.5];

  // ───── 1. الكون من بعيد
  await E(() => { window.__app.engine.setRotation(0.35, 0.22); });
  await hold(3.4); // مقدمة
  await hold(1.8);
  await snap('01-universe');
  await hold(1.2);

  // ───── 2. الصوت: لمسة وحدة
  await snapEl('strip-initial', '.strip');
  await clickEl('.sw-sound', 0.2);
  await hold(1.4);
  await snap('sw-sound-on');
  await snapEl('sw-sound-on-strip', '.strip');

  // ───── 3. قرصة: دخول عنقود منتج (سماعة لاسلكية)
  const P = 1;
  const pa = await anchor(0, P);
  await pinch(pa.x, pa.y, portrait ? 110 : 150, portrait ? 190 : 270, 0.95);
  await settle();
  await hold(2.0);
  await snap('02-product');

  // ───── 4. مسار رابح (تيار ذهبي) ثم مسار تجريبي
  const nReg = await E((p) => window.__app.engine.world.products[p].regions.length, P);
  const winIdx = await E((p) => window.__app.engine.world.products[p].paths.findIndex((x) => x.win), P);
  const testIdx = await E((p) => window.__app.engine.world.products[p].paths.findIndex((x) => !x.win), P);
  let a = await anchor(1, nReg + winIdx);
  await tapScreen(a.x, a.y);
  await hold(2.8);
  await snap('03-winning-path-gold');
  a = await anchor(1, nReg + testIdx);
  await tapScreen(a.x, a.y);
  await hold(2.0);
  await snap('04-test-path');
  await clickEl('.panel .ghost', 0.5);

  // ───── 5. مفتاح مسارات الفيديو
  await clickEl('.sw-paths', 1.3);
  await snap('sw-paths-off');
  await clickEl('.sw-paths', 1.4);
  await snap('sw-paths-on');
  await snapEl('sw-paths-strip', '.strip');

  // ───── 6. لمسة على مكتبة (الهوكات)
  const regHooks = await E((p) => window.__app.engine.world.products[p].regions.findIndex((r) => r.lib === 'hooks'), P);
  a = await anchor(1, regHooks);
  await tapScreen(a.x, a.y);
  await settle();
  await hold(2.0);
  await snap('05-library');
  // فلتر بالحالة
  const fcs = await E(() => document.querySelectorAll('.panel .fc').length);
  if (fcs > 1) {
    await clickEl('.panel .fc:nth-child(2)', 1.0);
    await snap('06-library-filter');
    await clickEl('.panel .fc:nth-child(1)', 0.3);
  }

  // ───── 7. لمسة على قطعة رابحة (العصبون)
  const winItem = await E(([p, r]) => { const items = window.__app.engine.world.products[p].regions[r].items; const i = items.findIndex((x) => x.state === 'win'); return i < 0 ? 0 : i; }, [P, regHooks]);
  a = await anchor(2, winItem);
  await tapScreen(a.x, a.y);
  await settle();
  await hold(2.0);
  await snap('07-neuron');
  // انتظر نبضة طبيعية ثم صوّر لحظة الانتقال بالمحور
  await hold(1.8);
  await snap('08-neuron-current-a');
  await hold(0.7);
  await snap('08-neuron-current-b');
  await hold(2.2);
  // لمسة على العصبون: شرارة يدوية
  await tapScreen(mid[0], mid[1]);
  await hold(0.9);
  await snap('08-neuron-tap-spark');
  await hold(2.4);

  // ───── 8. مفاتيح التيار والدخان
  await clickEl('.sw-smoke', 1.4);
  await snap('sw-smoke-off');
  await clickEl('.sw-smoke', 1.4);
  await snap('sw-smoke-on');
  await snapEl('sw-smoke-strip', '.strip');
  await clickEl('.sw-current', 1.0);
  await snap('sw-current-off');
  await hold(1.6);
  await clickEl('.sw-current', 0.2);
  await E(() => window.__app.engine.neuron.fire());
  await hold(1.5);
  await snap('sw-current-on');
  await snapEl('sw-current-strip', '.strip');
  await hold(2.0);

  // ───── 9. رجوع بالتبعيد: ثلاث انتقالات
  await clickEl('.zb.out', 0.2);
  await settle();
  await hold(1.0);
  await clickEl('.zb.out', 0.2);
  await settle();
  await hold(1.0);
  await clickEl('.zb.out', 0.2);
  await settle();
  await hold(1.2);

  // ───── 10. تدوير بالسحب ثم مفتاح الدوران
  await drag(W * 0.55, H * 0.62, -W * 0.28, H * 0.03, 0.9);
  await hold(0.6);
  await clickEl('.sw-rotate', 0.2);
  await hold(1.0);
  await snapEl('sw-rotate-off-strip', '.strip');
  await clickEl('.sw-rotate', 0.2);
  await hold(1.4);
  await snapEl('sw-rotate-on-strip', '.strip');

  // ───── 11. مفتاح الأسماء
  await clickEl('.sw-labels', 1.0);
  await snap('sw-labels-off');
  await clickEl('.sw-labels', 1.2);
  await snap('sw-labels-on');
  await snapEl('sw-labels-strip', '.strip');

  // ───── 12. مفتاح الجودة (تلقائي ← عالية ← متوسطة ← خفيفة)
  for (const name of ['high', 'medium', 'low', 'auto']) {
    await clickEl('.sw-quality', 0.8);
    await snap(`sw-quality-${name}`);
    await snapEl(`sw-quality-${name}-strip`, '.strip');
  }
  await E(() => window.__app.settings.set('quality.mode', 'high', false));
  await hold(0.8);

  // ───── 13. الإعدادات: أنواع المكتبات
  await clickEl('.gear', 1.0);
  await snap('09-settings');
  const chip = '.drawer .lc:nth-child(6)';
  await clickEl(chip, 1.4);
  await snap('10-settings-library-off');
  await clickEl(chip, 0.8);
  await clickEl('.drawer .x', 0.5);

  // ───── 14. إطفاء الصوت وإعادته (تصميم المفتاح وصوته)
  await clickEl('.sw-sound', 1.1);
  await snap('sw-sound-off');
  await snapEl('sw-sound-off-strip', '.strip');
  await clickEl('.sw-sound', 1.4);

  // ───── 15. ختام: الكون وهو يدور
  await hold(2.6);
  void H;
}
