// التصوير الآلي: فيديو (شاشة موبايل طولية + شاشة عريضة) + صور لكل مستوى وكل مفتاح، بصوت مركّب خارج الوقت الحقيقي.
// الاستعمال: node scripts/capture/run.mjs [--only phone|desktop] [--fps 30] [--dpr 3] [--out capture-out] [--quick]
// ملاحظة صادقة: التصوير بمتصفح برمجي (SwiftShader) بدون كرت شاشة، فالأرقام ما بتمثّل جهاز حقيقي. الصورة نفسها بجودة «عالية».
import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../../server/server.mjs';
import { tour } from './tour.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i < 0 ? d : (process.argv[i + 1] ?? true);
};
const fps = Number(arg('fps', 30));
const out = resolve(String(arg('out', 'capture-out')));
const only = arg('only', 'both');
const quick = process.argv.includes('--quick');
const dry = process.argv.includes('--dry'); // بدون صور ولا فيديو: اختبار الجولة والصوت بسرعة
const hooks = fileURLToPath(new URL('./page-hooks.js', import.meta.url));

const TARGETS = {
  // 480×1040 بكسل CSS × 3 = 1440×3120 (فئة 1440 لجالكسي S26 الترا)
  phone: { name: 'phone', w: 480, h: 1040, dpr: Number(arg('dpr', 3)), portrait: true, touch: true },
  desktop: { name: 'desktop', w: 1280, h: 720, dpr: Number(arg('dpr', 1)), portrait: false, touch: false },
};
if (quick || dry) for (const t of Object.values(TARGETS)) t.dpr = 0.5;

const server = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const IGNORE = [/GPU stall due to ReadPixels/i, /GL Driver Message/i];

async function runTarget(t) {
  const dir = join(out, t.name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'screens'), { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: t.w, height: t.h }, deviceScaleFactor: t.dpr, hasTouch: t.touch, isMobile: t.touch });
  await ctx.addInitScript({ path: hooks });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !IGNORE.some((r) => r.test(m.text()))) errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(`${base}/?capture=1`);
  await page.waitForFunction(() => window.__app && window.__cap);
  // جودة «عالية» بدقة الجهاز الحقيقي
  await page.evaluate((dpr) => {
    const a = window.__app;
    a.settings.set('quality.mode', 'high', false);
    a.settings.set('quality.dprHigh', Math.max(dpr, 1), false);
    a.engine.resize();
  }, t.dpr);

  const noAudio = join(dir, 'video-silent.mp4');
  const ff = dry ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', noAudio], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = ff ? once(ff, 'close') : null;
  let frames = 0;
  const t0 = Date.now();
  const frame = async () => {
    await page.evaluate((dt) => window.__cap.advance(dt), 1000 / fps);
    if (ff) {
      const buf = await page.screenshot({ type: 'jpeg', quality: 93 });
      if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
    }
    frames++;
    if (frames % 60 === 0) console.log(`[${t.name}] ${frames} frames (${(frames / fps).toFixed(1)}s of video), ${((Date.now() - t0) / 1000 / 60).toFixed(1)} min elapsed`);
  };
  const hold = async (secs) => {
    const n = Math.max(1, Math.round(secs * fps));
    for (let i = 0; i < n; i++) await frame();
  };
  let snapN = 0;
  const snap = async (name) => {
    if (dry) return;
    await page.screenshot({ path: join(dir, 'screens', `${name}.png`) });
    snapN++;
  };
  const snapEl = async (name, sel) => {
    if (dry) return;
    const box = await page.locator(sel).boundingBox();
    if (!box) return;
    const pad = 6;
    await page.screenshot({ path: join(dir, 'screens', `${name}.png`), clip: { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(t.w, box.width + pad * 2), height: box.height + pad * 2 } });
    snapN++;
  };

  await tour({ page, hold, snap, snapEl, fps, target: t });
  if (ff) {
    ff.stdin.end();
    await ffDone;
  }
  const log = await page.evaluate(() => window.__app.audioLog);
  const seconds = frames / fps;
  writeFileSync(join(dir, 'audio-log.json'), JSON.stringify(log));
  const fires = log.filter((e) => e.m === 'spikeFire').length;
  if (fires > seconds / 2) throw new Error(`too many spike sounds (${fires} in ${seconds.toFixed(0)}s)`);
  console.log(`[${t.name}] tour done: ${frames} frames, ${log.length} sound calls; rendering audio…`);

  // الصوت: نعيد تشغيل سجل النداءات بزمن افتراضي داخل OfflineAudioContext
  const b64 = await page.evaluate(async (dur) => {
    const app = window.__app;
    const { AudioEngine, audioConfigFrom } = window.__audioKit;
    const sr = 44100;
    const ctx = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
    const clk = { t: 0 };
    const s = app.settings;
    const eng = new AudioEngine(ctx, audioConfigFrom((k) => (k === 'sound.scale' ? s.str(k) : s.num(k))), () => clk.t);
    for (const e of app.audioLog) {
      clk.t = Math.max(0, e.t);
      const r = eng[e.m]?.(...e.a);
      if (r && typeof r.then === 'function') await r;
    }
    const buf = await ctx.startRendering();
    const n = buf.length;
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const bytes = new Uint8Array(44 + n * 4);
    const dv = new DataView(bytes.buffer);
    const wr = (o, str) => [...str].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    wr(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); wr(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); wr(36, 'data'); dv.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
      dv.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }, seconds);
  const wav = join(dir, 'audio.wav');
  writeFileSync(wav, Buffer.from(b64, 'base64'));
  if (dry) {
    console.log(`[${t.name}] dry run ok: ${seconds.toFixed(1)}s, audio ${(b64.length * 0.75 / 1e6).toFixed(1)} MB`);
    await ctx.close();
    return errors.length;
  }
  const final = join(dir, `almashhad-${t.name}.mp4`);
  const mux = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', noAudio, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', final], { stdio: 'inherit' });
  if (mux.status !== 0) throw new Error('ffmpeg mux failed');
  rmSync(noAudio);
  rmSync(wav);
  const mb = (statSync(final).size / 1e6).toFixed(1);
  console.log(`[${t.name}] done: ${final} (${seconds.toFixed(1)}s, ${mb} MB), ${snapN} screenshots, ${errors.length} console errors`);
  if (errors.length) console.error(errors.slice(0, 10).join('\n'));
  await ctx.close();
  return errors.length;
}

let bad = 0;
try {
  for (const t of Object.values(TARGETS)) if (only === 'both' || only === t.name) bad += await runTarget(t);
} finally {
  await browser.close();
  server.close();
}
process.exit(bad ? 1 : 0);
