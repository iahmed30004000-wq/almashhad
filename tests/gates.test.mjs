// بوابات الجودة (خطوة 4): فحص السيناريو، قالب المونتاج، فحص اللقطة، و«بيستنى مشاهدة / تم».
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { similarity, templateReasons } from '../server/gates.mjs';

describe('دوال نقية', () => {
  it('تشابه السيناريو: نفس النص 100 وفرق كبير قليل، والتطبيع العربي بيتجاهل التشكيل والهمزات', () => {
    const a = 'اشتري المنتج هلق واستفيد من العرض الخاص لحد نهاية الأسبوع وبيوصلك للباب';
    expect(similarity(a, a)).toBe(100);
    expect(similarity(a, 'أشتري المُنتَج هلق واستفيد من العرض الخاص لحد نهاية الأسبوع وبيوصلك للباب')).toBe(100);
    expect(similarity(a, 'قصة تانية تماماً عن مطبخ جديد وأدوات للطبخ السريع بدون تعب أبداً')).toBeLessThan(10);
    expect(similarity('', a)).toBe(0);
  });
  it('قالب المونتاج: مطابق أو كودات الأسباب', () => {
    const t = { minCuts: 9, maxCuts: 12, minCutMs: 2000, maxCutMs: 3000, keywords: 1 };
    const ok = { cuts: Array(10).fill(2500), arabicText: true, keywords: 1, endCard: true, instruments: false };
    expect(templateReasons(ok, t)).toEqual([]);
    expect(templateReasons({ ...ok, cuts: Array(8).fill(2500) }, t)).toEqual(['cuts_count']);
    expect(templateReasons({ ...ok, cuts: [...Array(9).fill(2500), 3500] }, t)).toEqual(['cut_length']);
    expect(templateReasons({ ...ok, arabicText: false, keywords: 2, endCard: false, instruments: true }, t).sort()).toEqual(['arabic_text', 'end_card', 'instruments', 'keyword']);
  });
});

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';

describe.skipIf(!DB)('بوابات الجودة على قاعدة', () => {
  let pool, server, base_, cookie, hermes, claude, jobs, settings, ptypes, createBank;
  const j = async (method, path, { body, token } = {}) => {
    const r = await fetch(base_ + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const set = (key, value) => j('PUT', `/api/settings/${key}`, { body: { value } });
  const rpc = async (token, name, args = {}) => {
    const r = await fetch(base_ + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    const b = await r.json();
    if (b.error) return { rpcError: b.error };
    const t = b.result.content[0].text;
    try {
      return { v: JSON.parse(t), isError: b.result.isError };
    } catch {
      return { v: t, isError: b.result.isError };
    }
  };
  // بذر قطع جاهزة لمنتج: type, عدد
  const seed = async (code, type, n, tag, source = 'real') => {
    const pr = (await pool.query('SELECT id FROM product WHERE code = $1', [code])).rows[0].id;
    await pool.query("INSERT INTO piece (product_id, type, source, source_ref, from_ms, to_ms, drive_url, made_by) SELECT $1, $2, $3, $4 || g, g, g + 1, 'https://drive.google.com/file/d/' || $4 || g || '/view', 'test' FROM generate_series(1, $5) g", [pr, type, source, tag, n]);
  };
  const reset = async () => {
    await pool.query('DELETE FROM combo');
    await pool.query('DELETE FROM job');
    await pool.query('DELETE FROM piece');
  };

  beforeAll(async () => {
    if (!/_test(\?|$)/.test(DB)) throw new Error('TEST_DATABASE_URL لازم تنتهي بـ _test');
    const dist = await mkdtemp(join(tmpdir(), 'mashhad-dist-'));
    await writeFile(join(dist, 'index.html'), '<canvas></canvas>');
    process.env.DIST_DIR = dist;
    const dbmod = await import('../server/db.mjs');
    const srvmod = await import('../server/server.mjs');
    const { createAuth } = await import('../server/auth.mjs');
    const { createSettings } = await import('../server/settings.mjs');
    const { createTokens } = await import('../server/tokens.mjs');
    const { createLinks } = await import('../server/links.mjs');
    const { createJobs } = await import('../server/jobs.mjs');
    const { createVault } = await import('../server/vault.mjs');
    const { createImporter } = await import('../server/importer.mjs');
    const { createAdSync } = await import('../server/adsync.mjs');
    const { createMcp } = await import('../server/mcp.mjs');
    const { createPieces } = await import('../server/pieces.mjs');
    ({ createBank } = await import('../server/bank.mjs'));
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const jtypes = JSON.parse(await readFile(new URL('../server/jobtypes.json', import.meta.url), 'utf8'));
    ptypes = JSON.parse(await readFile(new URL('../server/piecetypes.json', import.meta.url), 'utf8'));
    jobs = createJobs({ pool, settings, types: jtypes, notify: { send: async () => ({ sent: true }) } });
    const pieces = createPieces({ pool, jobs, types: ptypes });
    const bank = createBank({ pool, settings, jobs, types: ptypes });
    const mcp = createMcp({ jobs, pieces, bank, roles: jtypes.roles });
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), jobs, mcp, pieces, bank });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base_ = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base_ + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    hermes = (await j('POST', '/api/jobs/keys', { body: { role: 'hermes' } })).body.token;
    claude = (await j('POST', '/api/jobs/keys', { body: { role: 'claude' } })).body.token;
    await pool.query("INSERT INTO product (code, name, kind) VALUES ('GT01', 'بوابات', 'exact'), ('GT02', 'ثاني', 'exact')");
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  // وصفة الفيديو الافتراضية: هوك مرتبط 1، دخيلة 1، لقطة منتج 3، شرح 3، نهاية 1، CTA 1
  const stock = async (code, hooks) => {
    await seed(code, 'hook_related', hooks, `${code}h`);
    await seed(code, 'intrusive_related', 6, `${code}i`);
    await seed(code, 'product_clip', 12, `${code}p`);
    await seed(code, 'explain_scene', 12, `${code}e`);
    await seed(code, 'ending', 6, `${code}n`);
    await seed(code, 'cta', 6, `${code}c`);
  };

  const DRIVE = 'https://drive.google.com/file/d/abc/view';
  const SC1 = 'اشتري المنتج هلق واستفيد من العرض الخاص لحد نهاية الأسبوع وبيوصلك للباب بدون أي تعب أو مصاريف زيادة';
  const SC_DIFF = 'تخيّل مطبخك بلا فوضى: كل شي بمكانه وعلى الإيد، وبكبسة وحدة بتخلّص التحضير قبل ما تخلص القهوة';
  const takeOf = async (token, type) => (await rpc(token, 'take_work', { types: [type] })).v;

  it('سيناريو: ما بيخلص بلا فحص ناجح، والمشابه بيترفض بنسبة، والمختلف بينقبل، ومنتج تاني مستقل', async () => {
    await reset();
    await pool.query('DELETE FROM scenario_text');
    await jobs.put({ type: 'scenario', ref: 'S-1', payload: { product: 'GT01' } }, 'test');
    const t1 = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'finish_work', { id: t1.id, drive_url: DRIVE })).v).toBe('scenario_unchecked');
    expect((await rpc(hermes, 'check_scenario', { job_id: t1.id, text: 'قصير' })).v).toBe('bad_text');
    expect((await rpc(hermes, 'check_scenario', { job_id: t1.id, text: 'اتصل على 0791234567 هلق لتطلب العرض الخاص' })).v).toBe('customer_data');
    expect((await rpc(claude, 'check_scenario', { job_id: t1.id, text: SC1 })).v).toBe('not_yours');
    expect((await rpc(hermes, 'check_scenario', { job_id: t1.id, text: SC1 })).v).toEqual({ ok: true, similarityPct: 0 });
    expect((await rpc(hermes, 'finish_work', { id: t1.id, drive_url: DRIVE })).v).toMatchObject({ status: 'done' });
    // سيناريو تاني بنفس المنتج بيشبه الأول
    await jobs.put({ type: 'scenario', ref: 'S-2', payload: { product: 'GT01' } }, 'test');
    const t2 = await takeOf(hermes, 'scenario');
    const sim = (await rpc(hermes, 'check_scenario', { job_id: t2.id, text: `${SC1} وبسعر مميز` })).v;
    expect(sim).toMatchObject({ ok: false, reason: 'too_similar', maxPct: 60, similarTo: 'S-1' });
    expect(sim.similarityPct).toBeGreaterThanOrEqual(60);
    expect((await rpc(hermes, 'finish_work', { id: t2.id, drive_url: DRIVE })).v).toBe('scenario_unchecked'); // الراسب ما بيخلّص
    expect((await rpc(hermes, 'check_scenario', { job_id: t2.id, text: SC_DIFF })).v.ok).toBe(true);
    expect((await rpc(hermes, 'finish_work', { id: t2.id, drive_url: DRIVE })).v).toMatchObject({ status: 'done' });
    // منتج تاني: نفس النص ما بيتقارن مع GT01
    await jobs.put({ type: 'scenario', ref: 'S-3', payload: { product: 'GT02' } }, 'test');
    const t3 = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: t3.id, text: SC1 })).v.ok).toBe(true);
    // العتبة إعداد: بنرفعها لـ100 فبيعدّي
    await set('scenario.maxSimilarityPct', 100);
    await jobs.put({ type: 'scenario', ref: 'S-4', payload: { product: 'GT01' } }, 'test');
    const t4 = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: t4.id, text: SC1 })).v).toMatchObject({ ok: true, similarityPct: 100 });
    await set('scenario.maxSimilarityPct', 60);
    // أداة الفحص للسيناريو بس
    await jobs.put({ type: 'music', ref: 'M-1' }, 'test');
    const m = await takeOf(hermes, 'music');
    expect((await rpc(hermes, 'check_scenario', { job_id: m.id, text: SC1 })).v).toBe('not_a_scenario_job');
  });

  const goodMontage = (extra = {}) => ({ cuts_ms: Array(10).fill(2500), arabic_text: true, keywords: 1, end_card: true, instruments: false, ...extra });

  it('مونتاج: ما بيخلص إلا بعد مطابقة القالب، وبعدها التركيبة «بيستنى مشاهدة» وبعدين «تم»', async () => {
    await reset();
    await stock('GT01', 2);
    await set('bank.targetVideos', 2);
    await set('bank.seriesSize', 2);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'GT01' } });
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'GT01', expectJobs: 2 } });
    const t = await takeOf(claude, 'montage');
    expect((await rpc(claude, 'finish_work', { id: t.id, drive_url: DRIVE })).v).toBe('montage_unchecked');
    const bad = (await rpc(claude, 'check_montage', { job_id: t.id, ...goodMontage({ cuts_ms: Array(7).fill(4000), end_card: false }) })).v;
    expect(bad).toEqual({ ok: false, reasons: ['cuts_count', 'cut_length', 'end_card'] });
    expect((await rpc(claude, 'finish_work', { id: t.id, drive_url: DRIVE })).v).toBe('montage_unchecked');
    expect((await rpc(claude, 'check_montage', { job_id: t.id, ...goodMontage({ cuts_ms: [] }) })).v).toBe('bad_cuts');
    expect((await rpc(hermes, 'check_montage', { job_id: t.id, ...goodMontage() })).v).toBe('not_yours');
    expect((await rpc(claude, 'check_montage', { job_id: t.id, ...goodMontage() })).v).toEqual({ ok: true });
    expect((await rpc(claude, 'finish_work', { id: t.id, drive_url: DRIVE })).v).toMatchObject({ status: 'done' });
    expect((await pool.query("SELECT state FROM combo WHERE job_id = $1", [t.id])).rows[0].state).toBe('review');
    const g = (await j('GET', '/api/pieces/gap?product=GT01')).body.products[0];
    expect(g.combos).toMatchObject({ queued: 1, review: 1, done: 0 });
    // «تم»: أحمد بس، وبتأكيد العدد
    const cid = (await pool.query("SELECT id FROM combo WHERE state = 'review'")).rows[0].id;
    expect((await j('POST', `/api/pieces/combos/${cid}/watched`, { token: claude, body: {} })).status).toBe(403);
    expect((await j('POST', '/api/pieces/combos/watched', { body: { product: 'GT01' } })).body.error).toBe('expect_required');
    expect((await j('POST', '/api/pieces/combos/watched', { body: { product: 'GT01', expect: 0 } })).body.error).toBe('changed');
    expect((await j('POST', '/api/pieces/combos/watched', { body: { product: 'GT01', expect: 1 } })).body).toEqual({ watched: 1 });
    expect((await j('POST', `/api/pieces/combos/${cid}/watched`, { body: {} })).status).toBe(404); // صارت تم
    expect((await pool.query('SELECT state FROM combo WHERE id = $1', [cid])).rows[0].state).toBe('done');
    // القالب إعداد: بنضيّق عدد القطعات فبيرفض نفس الفيديو
    await set('template.maxCuts', 9);
    const t2 = await takeOf(claude, 'montage');
    expect((await rpc(claude, 'check_montage', { job_id: t2.id, ...goodMontage() })).v.reasons).toEqual(['cuts_count']);
    await set('template.maxCuts', 12);
    // الحالات الجديدة ما بتنلغى ولا بتتحرّر قطعها
    expect((await j('POST', `/api/pieces/combos/${cid}/cancel`, { body: {} })).status).toBe(404);
  });

  it('فحص اللقطة: pass بيسمح، fail بيسحب اللقطة وبيطلب بدالها بحد أعلى', async () => {
    await reset();
    await set('bank.clipRedoMax', 1);
    // شغلة فلو أصلية بتطلّع لقطة ai
    await jobs.put({ type: 'flow_clip', ref: 'F-1', payload: { product: 'GT01', piece_type: 'product_clip', count: 1 } }, 'test');
    const f = await takeOf(claude, 'flow_clip');
    const pc = (await rpc(claude, 'add_piece', { job_id: f.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/clip1/view' })).v;
    expect(pc.source).toBe('ai');
    await jobs.put({ type: 'clip_check', ref: 'C-1', payload: { product: 'GT01' } }, 'test');
    const c1 = await takeOf(claude, 'clip_check');
    expect((await rpc(claude, 'finish_work', { id: c1.id })).v).toBe('clip_unchecked');
    expect((await rpc(claude, 'check_clip', { job_id: c1.id, piece_id: pc.id, verdict: 'maybe' })).v).toBe('bad_verdict');
    expect((await rpc(claude, 'check_clip', { job_id: c1.id, piece_id: pc.id, verdict: 'fail' })).v).toBe('reason_required');
    const fail = (await rpc(claude, 'check_clip', { job_id: c1.id, piece_id: pc.id, verdict: 'fail', reason: 'الفم ما بيطابق الصوت' })).v;
    expect(fail).toMatchObject({ ok: false, retired: true, requeued: true, redo: 1 });
    expect((await pool.query('SELECT state FROM piece WHERE id = $1', [pc.id])).rows[0].state).toBe('retired');
    expect((await rpc(claude, 'finish_work', { id: c1.id })).v).toMatchObject({ status: 'done' });
    const redo = (await pool.query("SELECT payload, status FROM job WHERE type = 'flow_clip' AND payload->>'redo' = '1'")).rows;
    expect(redo.length).toBe(1);
    expect(redo[0]).toMatchObject({ status: 'queued', payload: { product: 'GT01', piece_type: 'product_clip', count: 1, redo: 1 } });
    // اللقطة البديلة بترث العدّاد؛ لو رسبت وحد الإعادة 1: بتنسحب بدون طلب جديد
    const f2 = await takeOf(claude, 'flow_clip');
    const pc2 = (await rpc(claude, 'add_piece', { job_id: f2.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/clip2/view' })).v;
    await jobs.put({ type: 'clip_check', ref: 'C-2', payload: { product: 'GT01' } }, 'test');
    const c2 = await takeOf(claude, 'clip_check');
    expect((await rpc(claude, 'check_clip', { job_id: c2.id, piece_id: pc2.id, verdict: 'fail', reason: 'تشوّه باليد' })).v).toMatchObject({ ok: false, retired: true, requeued: false, reason: 'redo_limit' });
    expect((await pool.query("SELECT count(*)::int AS n FROM job WHERE type = 'flow_clip' AND status = 'queued'")).rows[0].n).toBe(0);
    // لقطة حقيقية مش للفحص، والنجاح
    await set('bank.clipRedoMax', 3);
    await seed('GT01', 'product_clip', 1, 'real1');
    const real = (await pool.query("SELECT id FROM piece WHERE source = 'real' AND state = 'ready'")).rows[0].id;
    await jobs.put({ type: 'clip_check', ref: 'C-3', payload: { product: 'GT01' } }, 'test');
    const c3 = await takeOf(claude, 'clip_check');
    expect((await rpc(claude, 'check_clip', { job_id: c3.id, piece_id: real, verdict: 'pass' })).v).toBe('not_an_ai_piece');
    await jobs.put({ type: 'flow_clip', ref: 'F-3', payload: { product: 'GT01', piece_type: 'product_clip', count: 1 } }, 'test');
    const f3 = await takeOf(claude, 'flow_clip');
    const pc3 = (await rpc(claude, 'add_piece', { job_id: f3.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/clip3/view' })).v;
    expect((await rpc(claude, 'check_clip', { job_id: c3.id, piece_id: pc3.id, verdict: 'pass' })).v).toEqual({ ok: true });
    expect((await rpc(claude, 'finish_work', { id: c3.id })).v).toMatchObject({ status: 'done' });
  });

  it('حمايات: نص سيناريو طويل بالعربي يمرّ من الباب، حد الفحوصات، منتج مجهول، وفحص لقطة بمنتج غلط أو حكم تاني', async () => {
    await reset();
    await pool.query('DELETE FROM scenario_text');
    const words = Array.from({ length: 900 }, (_, i) => `كلمة${String.fromCharCode(0x0627 + (i % 26))}${String.fromCharCode(0x0627 + ((i * 7) % 26))}`);
    const long = words.join(' ').slice(0, 5000); // ~10 كيلوبايت بـUTF-8 (فوق حد 4096 العادي)
    await jobs.put({ type: 'scenario', ref: 'S-9', payload: { product: 'GT01' } }, 'test');
    const t = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: t.id, text: long })).v.ok).toBe(true);
    await set('scenario.maxChecks', 2);
    expect((await rpc(hermes, 'check_scenario', { job_id: t.id, text: `${SC1} مرة تانية` })).v.ok).toBe(true);
    expect((await rpc(hermes, 'check_scenario', { job_id: t.id, text: SC_DIFF })).v).toBe('too_many_checks');
    await set('scenario.maxChecks', 10);
    await jobs.put({ type: 'scenario', ref: 'S-10', payload: { product: 'NOPE1' } }, 'test');
    const t2 = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: t2.id, text: SC1 })).v).toBe('bad_product');
    // لقطة: منتج غلط وحكم تاني
    await jobs.put({ type: 'flow_clip', ref: 'F-9', payload: { product: 'GT02', piece_type: 'product_clip', count: 1 } }, 'test');
    const f = await takeOf(claude, 'flow_clip');
    const pc = (await rpc(claude, 'add_piece', { job_id: f.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/clip9/view' })).v;
    await jobs.put({ type: 'clip_check', ref: 'C-9', payload: { product: 'GT01' } }, 'test');
    const c = await takeOf(claude, 'clip_check');
    expect((await rpc(claude, 'check_clip', { job_id: c.id, piece_id: pc.id, verdict: 'pass' })).v).toBe('product_mismatch');
    expect((await pool.query('SELECT state FROM piece WHERE id = $1', [pc.id])).rows[0].state).toBe('ready');
    await jobs.put({ type: 'clip_check', ref: 'C-10', payload: { product: 'GT02' } }, 'test');
    const c2 = await takeOf(claude, 'clip_check');
    expect((await rpc(claude, 'check_clip', { job_id: c2.id, piece_id: pc.id, verdict: 'pass' })).v).toEqual({ ok: true });
    expect((await rpc(claude, 'check_clip', { job_id: c2.id, piece_id: pc.id, verdict: 'fail', reason: 'تشوّه' })).v).toBe('already_checked');
    expect((await pool.query('SELECT state FROM piece WHERE id = $1', [pc.id])).rows[0].state).toBe('ready');
  });

  it('الفحص بيرتبط بأخذة الشغلة: بعد فشل وتحويل لClaude بيلزم فحص جديد، وفحص راسب بعد ناجح بيمنع الإنهاء، وسكّرتها بإيدي بتقدّم التركيبة', async () => {
    await reset();
    await pool.query('DELETE FROM scenario_text');
    await jobs.put({ type: 'scenario', ref: 'S-20', payload: { product: 'GT01' } }, 'test');
    const t = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: t.id, text: SC1 })).v.ok).toBe(true);
    // هيرمز فشل بعد ما نجح الفحص: Claude بياخدها (بديل) وبيلزمه فحص جديد
    await rpc(hermes, 'fail_work', { id: t.id, reason: 'علق' });
    const again = await takeOf(claude, 'scenario');
    expect(again).toMatchObject({ id: t.id, viaFallback: true });
    expect((await rpc(claude, 'finish_work', { id: t.id, drive_url: DRIVE })).v).toBe('scenario_unchecked');
    expect((await rpc(claude, 'check_scenario', { job_id: t.id, text: SC_DIFF })).v.ok).toBe(true);
    // فحص راسب بعد الناجح (نفس الشغلة): نص مشابه لسيناريو قبله
    await jobs.put({ type: 'scenario', ref: 'S-21', payload: { product: 'GT01' } }, 'test');
    const u = await takeOf(hermes, 'scenario');
    expect((await rpc(hermes, 'check_scenario', { job_id: u.id, text: SC_DIFF })).v.ok).toBe(false);
    expect((await rpc(hermes, 'finish_work', { id: u.id, drive_url: DRIVE })).v).toBe('scenario_unchecked');
    expect((await rpc(claude, 'finish_work', { id: t.id, drive_url: DRIVE })).v).toMatchObject({ status: 'done' });
    // فحصين متزامنين لمنتج واحد: واحد بس بيعدّي
    await jobs.put({ type: 'scenario', ref: 'S-22', payload: { product: 'GT02' } }, 'test');
    await jobs.put({ type: 'scenario', ref: 'S-23', payload: { product: 'GT02' } }, 'test');
    const a = await takeOf(hermes, 'scenario');
    const b = await takeOf(hermes, 'scenario');
    const both = await Promise.all([rpc(hermes, 'check_scenario', { job_id: a.id, text: SC1 }), rpc(hermes, 'check_scenario', { job_id: b.id, text: SC1 })]);
    expect(both.map((r) => r.v.ok).sort()).toEqual([false, true]);
  });

  it('مونتاج سكّرته بإيدك: التركيبة بتتقدّم، ومسار «تم» الجماعي ما بيقبل مفتاح', async () => {
    await reset();
    await stock('GT01', 1);
    await set('bank.targetVideos', 1);
    await set('bank.seriesSize', 1);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'GT01' } });
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'GT01', expectJobs: 1 } });
    const t = await takeOf(claude, 'montage');
    await rpc(claude, 'fail_work', { id: t.id, reason: 'علق' });
    expect((await j('POST', `/api/jobs/${t.id}/done`, { body: { drive_url: DRIVE, result: 'سكّرته بإيدي' } })).status).toBe(200);
    expect((await pool.query('SELECT state FROM combo WHERE job_id = $1', [t.id])).rows[0].state).toBe('review');
    for (const token of [claude, hermes]) expect((await j('POST', '/api/pieces/combos/watched', { token, body: { product: 'GT01', expect: 5 } })).status).toBe(403);
  });

  it('إعدادات البوابات: أحمد بس وبحدود', async () => {
    expect((await j('PUT', '/api/settings/template.minCuts', { token: claude, body: { value: 3 } })).status).toBe(403);
    expect((await set('scenario.maxSimilarityPct', 0)).status).toBe(422);
    expect((await set('template.minCutMs', 10)).status).toBe(422);
  });
});
