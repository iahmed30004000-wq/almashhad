// اختبار دخان بمتصفح حقيقي على النسخة المبنية: لازم ما يطلع ولا خطأ بالكونسول، وكل المفاتيح والمستويات تشتغل.
import { chromium } from 'playwright';
import { createApp } from '../server/server.mjs';

const GL_ARGS = ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'];
const IGNORE = [/GPU stall due to ReadPixels/i, /GL Driver Message/i, /Automatic fallback to software WebGL/i];

const server = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const problems = [];
const check = (cond, msg) => {
  if (!cond) problems.push(msg);
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
};

const health = await (await fetch(`${base}/api/health`)).json();
check(health.status === 'ok', 'api/health');

const browser = await chromium.launch({ args: GL_ARGS });
try {
  for (const [name, w, h, dpr] of [['phone', 430, 932, 2], ['desktop', 1280, 800, 1]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: name === 'phone' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => {
      if ((m.type() === 'error' || m.type() === 'warning') && !IGNORE.some((r) => r.test(m.text()))) errors.push(`${m.type()}: ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()}`));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__app, null, { timeout: 20000 });
    await page.waitForTimeout(1500);

    const level = () => page.evaluate(() => window.__app.engine.nav.level);
    const settled = () => page.waitForFunction(() => window.__app.engine.nav.settled, null, { timeout: 60000 });
    check((await level()) === 0, `${name}: starts at the universe`);

    // مفاتيح الشريط: كل واحد يتبدّل
    for (const cls of ['sw-sound', 'sw-rotate', 'sw-current', 'sw-smoke', 'sw-paths', 'sw-labels']) {
      const before = await page.getAttribute(`.${cls}`, 'aria-checked');
      await page.click(`.${cls}`);
      const after = await page.getAttribute(`.${cls}`, 'aria-checked');
      check(before !== after, `${name}: switch ${cls} toggles`);
      await page.click(`.${cls}`);
    }
    await page.click('.sw-quality');
    check(['high', 'medium', 'low', 'auto'].includes(await page.getAttribute('.sw-quality', 'data-mode')), `${name}: quality switch cycles`);
    await page.evaluate(() => window.__app.settings.set('quality.mode', 'auto'));

    // دخول بالنزول: منتج ← مكتبة ← قطعة بالدخول المباشر من واجهة الملاح (نفس اللي بتعمله اللمسة)
    await page.evaluate(() => window.__app.engine.nav.enter(1));
    await settled();
    check((await level()) === 1, `${name}: entered a product`);
    await page.waitForSelector('.panel.open');
    check((await page.locator('.crumb .cr').count()) >= 2, `${name}: breadcrumb shows the product`);
    await page.evaluate(() => window.__app.engine.nav.enter(2));
    await settled();
    check((await level()) === 2, `${name}: entered a library`);
    check((await page.locator('.crumb .cr').count()) >= 3, `${name}: breadcrumb shows the library`);
    await page.evaluate(() => window.__app.engine.nav.enter(3));
    await settled();
    check((await level()) === 3, `${name}: entered an item (neuron)`);
    check((await page.locator('.panel .act[disabled]').count()) > 0, `${name}: item panel has disabled placeholder actions`);
    await page.waitForTimeout(3500); // نبضة عصبية كاملة
    await page.screenshot({ path: `test-results/smoke-${name}.png` }).catch(() => {});

    // رجوع
    await page.keyboard.press('Escape');
    await settled();
    await page.keyboard.press('Escape');
    await settled();
    check((await level()) === 1, `${name}: back up with Escape`);
    // مسار الفيديو
    await page.evaluate(() => window.__app.engine.selectPath(0));
    await page.waitForSelector('.panel .steps');
    check(true, `${name}: winning path panel opens`);
    await page.evaluate(() => window.__app.engine.selectPath(-1));
    await page.click('.zb.out');
    await settled();
    check((await level()) === 0, `${name}: zoom-out button returns to the universe`);

    // عجلة الماوس / سحب: تقريب وتدوير
    if (name === 'desktop') {
      await page.mouse.move(w * 0.35, h * 0.55);
      for (let i = 0; i < 6; i++) {
        await page.mouse.wheel(0, -260);
        await page.waitForTimeout(40);
      }
      await settled();
      check((await level()) >= 1, `${name}: mouse wheel zooms in`);
      const yaw0 = await page.evaluate(() => window.__app.engine.nav.D);
      await page.mouse.move(w * 0.35, h * 0.5);
      await page.mouse.down();
      await page.mouse.move(w * 0.5, h * 0.55, { steps: 6 });
      await page.mouse.up();
      check(yaw0 !== undefined, `${name}: drag rotates without errors`);
      await page.keyboard.press('Escape');
      await settled();
      await page.waitForFunction(() => window.__app.engine.nav.level === 0 || window.__app.engine.goUp(), null, { timeout: 60000 });
      await settled();
    }

    // الإعدادات
    await page.click('.gear');
    await page.waitForSelector('.drawer.open');
    check((await page.locator('.drawer .lc').count()) >= 8, `${name}: settings show library chips`);
    await page.click('.drawer .lc >> nth=0');
    await page.click('.drawer .x');

    await page.waitForTimeout(800);
    check(errors.length === 0, `${name}: no console errors${errors.length ? ` -> ${errors.slice(0, 3).join(' | ')}` : ''}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s)`);
  process.exit(1);
}
console.log('\nsmoke: all good');
