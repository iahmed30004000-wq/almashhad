/* global performance, requestAnimationFrame, WebGL2RenderingContext, WebGLRenderingContext */
// يشغّل فحص ?perf=1 بمتصفح برمجي على النسخة المبنية (dist) ويطبع جدول: الخطوة، الإطارات، p95، أسوأ إطار، وكم برنامج شيدر انترجم.
// الأرقام من كرت برمجي (SwiftShader): مش أرقام جهاز حقيقي، بس التوقفات من الترجمة والبناء بتبان فيه كمان. للمقارنة قبل/بعد.
// الاستعمال: npm run build && node scripts/perf-run.mjs [عرض] [ارتفاع] [dpr] [ثواني الوقوف] [جودة]
import { chromium } from 'playwright';
import { createApp } from '../server/server.mjs';

const [w = 1536, h = 864, dpr = 1.25, dwell = 3, quality = 'high'] = process.argv.slice(2).map((x, i) => (i === 4 ? x : Number(x)));
const server = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
try {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  // قياس زمن ترجمة الشيدر وربط البرامج ورفع التكستشر داخل الصفحة (JS-side)، مع وقت كل حدث
  await page.addInitScript(() => {
    window.__glt = [];
    const wrap = (proto, name, kind) => {
      const orig = proto[name];
      proto[name] = function (...a) {
        const t = performance.now();
        const r = orig.apply(this, a);
        const ms = performance.now() - t;
        window.__glt.push({ t, kind, ms });
        return r;
      };
    };
    for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
      for (const [n, k] of [['compileShader', 'compile'], ['linkProgram', 'link'], ['getProgramParameter', 'linkStatus'], ['getShaderParameter', 'shaderStatus'], ['texImage2D', 'texture'], ['texSubImage2D', 'texture'], ['bufferData', 'buffer'], ['readPixels', 'readPixels']]) wrap(C.prototype, n, k);
    }
  });
  await page.addInitScript(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (now) => {
      window.__frames.push({ t: now, dt: now - last, pr: window.__app?.engine?.renderer?.info?.programs?.length ?? -1 });
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.goto(`${base}/?perf=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__app, null, { timeout: 30000 });
  await page.evaluate(([d, q]) => {
    const s = window.__app.settings;
    s.set('perf.dwellSeconds', d, false);
    s.set('quality.mode', q, false);
  }, [dwell, quality]);
  // زمن بناء محتوى الطبقات (جافاسكربت على الخيط الرئيسي) عند الدخول: منتج/مكتبة/عصبون
  await page.evaluate(() => {
    window.__builds = [];
    const e = window.__app.engine;
    for (const [i, name] of [[1, 'setProduct'], [2, 'setRegion'], [3, 'setItem']]) {
      const l = e.layers[i];
      const orig = l[name].bind(l);
      l[name] = (...a) => {
        const t = performance.now();
        const r = orig(...a);
        window.__builds.push({ name: `${name}(level ${i})`, ms: Math.round(performance.now() - t), at: Math.round(t) });
        return r;
      };
    }
  });
  await page.click('.perf-go');
  await page.waitForSelector('.perf-tbl', { timeout: 600000 });
  const rep = await page.evaluate(() => window.__perfReport);
  const glt = await page.evaluate(() => window.__glt);
  console.log('step  level  frames  fps  p95ms  worstms  programs+  shader/link ms  texture ms  buffer ms');
  for (const r of rep.rows) {
    const sum = (kinds) => Math.round(glt.filter((e) => e.t >= r.t0 && e.t <= r.t1 && kinds.includes(e.kind)).reduce((a, e) => a + e.ms, 0));
    console.log(`${r.step.padEnd(6)}${String(r.level).padEnd(7)}${String(r.frames).padEnd(8)}${String(r.fps).padEnd(5)}${String(r.p95Ms).padEnd(7)}${String(r.worstMs).padEnd(9)}${String(r.compiled ?? '-').padEnd(10)}${String(sum(['compile', 'link', 'linkStatus', 'shaderStatus'])).padEnd(16)}${String(sum(['texture'])).padEnd(12)}${sum(['buffer'])}`);
  }
  const builds = await page.evaluate(() => window.__builds);
  console.log('builds (js ms):', builds.filter((b) => b.ms > 0).map((b) => `${b.name}=${b.ms}`).join(' · ') || 'none');
  const frames = await page.evaluate(() => window.__frames);
  const big = frames.filter((f) => f.dt > 100).map((f) => `${Math.round(f.dt)}@${Math.round(f.t)}`);
  console.log(`frames over 100 ms: ${big.length} → ${big.slice(0, 12).join(' ')}`);
  console.log(`first frames (ms): ${frames.slice(0, 8).map((f) => Math.round(f.dt)).join(' ')}`);
  console.log(`programs per first frames: ${frames.slice(0, 8).map((f) => f.pr).join(' ')} → at end ${frames.at(-1).pr}`);
  const before = glt.filter((e) => e.t < rep.rows[0].t0);
  console.log(`before first step (page start): shader/link ${Math.round(before.filter((e) => ['compile', 'link', 'linkStatus', 'shaderStatus'].includes(e.kind)).reduce((a, e) => a + e.ms, 0))} ms, texture ${Math.round(before.filter((e) => e.kind === 'texture').reduce((a, e) => a + e.ms, 0))} ms`);
  console.log('step starts:', rep.rows.map((r) => r.step + r.level + '@' + Math.round(r.t0)).join(' '));
  console.log(`gpu: ${rep.device.gpu} · tier: ${rep.quality.tier}`);
} finally {
  await browser.close();
  server.close();
}
