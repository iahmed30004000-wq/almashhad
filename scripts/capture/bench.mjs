import { chromium } from 'playwright';
import { createApp } from '../../server/server.mjs';
import { fileURLToPath } from 'node:url';
const hooks = fileURLToPath(new URL('./page-hooks.js', import.meta.url));
const server = createApp(); await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
for (const [w, h, dpr, lvl] of [[1280, 720, 1, 0], [1280, 720, 1, 3], [480, 1040, 2, 0], [480, 1040, 3, 0], [480, 1040, 3, 3]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
  await ctx.addInitScript({ path: hooks });
  const page = await ctx.newPage();
  await page.goto(base + '/?capture=1');
  await page.waitForFunction(() => window.__app && window.__cap);
  await page.evaluate(([dpr, lvl]) => { const a = window.__app; a.settings.set('quality.mode', 'high', false); a.settings.set('quality.dprHigh', dpr, false); a.engine.skipIntro(); if (lvl === 3) a.engine.jumpTo(1, 3, 2); }, [dpr, lvl]);
  for (let i = 0; i < 3; i++) await page.evaluate(() => window.__cap.advance(33.3));
  const t0 = Date.now();
  const n = 6;
  for (let i = 0; i < n; i++) { await page.evaluate(() => window.__cap.advance(33.3)); await page.screenshot({ type: 'jpeg', quality: 90 }); }
  console.log(`${w}x${h}@${dpr} L${lvl}: ${((Date.now() - t0) / n).toFixed(0)} ms/frame (advance+screenshot)`);
  await ctx.close();
}
await browser.close(); server.close();
