// باب «جاهز» (mashhad-ready.v1) للميديا باير: مفتاح بصلاحية ready:read بس، قراءة بس، عنصر = number وkind وproductCode بس،
// since ضروري، مؤشر مربوط بالمنفّذ وsince، وكل منفّذ بيشوف شغله هو بس. على قاعدة حقيقية (مثل باقي اختبارات الأبواب).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { parseSince } from '../server/ready.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const T0 = '2026-12-01T10:00:00.000Z';

describe('since (دالة نقية)', () => {
  it('يوم بتوقيت عمّان أو لحظة بمنطقة، وغير هيك 400', () => {
    expect(parseSince('2026-12-13')).toBe('2026-12-12T21:00:00.000Z'); // عمّان UTC+3
    expect(parseSince('2026-12-13T10:00:00Z')).toBe('2026-12-13T10:00:00.000Z');
    expect(parseSince('2026-12-13T10:00:00+03:00')).toBe('2026-12-13T07:00:00.000Z');
    for (const bad of ['', 'yesterday', '2026-13-40', '2026-02-30', '2026-12-13T10:00:00', '1; DROP', '2026-12-13T25:00:00Z', null, undefined]) {
      expect(() => parseSince(bad), String(bad)).toThrow();
    }
  });
});

describe.skipIf(!DB)('باب جاهز على قاعدة', () => {
  let pool, server, base, cookie, key, keyNoScope, settings;
  const get = async (path, { token = key, cookieAuth = false, headers = {} } = {}) => {
    const r = await fetch(base + path, { headers: { ...(cookieAuth ? { cookie } : token ? { authorization: `Bearer ${token}` } : {}), ...headers }, redirect: 'manual' });
    return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json().catch(() => null) };
  };
  const j = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie, origin: base }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  // كل الصفحات (حجم الصفحة بالاختبار 3): بيمشي على المؤشر لحد ما يخلص
  const drain = async (doer, since = '2026-01-01') => {
    const items = [];
    let cursor = null;
    for (let i = 0; i < 50; i++) {
      const r = (await get(`/api/v1/mashhad/ready?doer=${doer}&since=${since}${cursor ? `&cursor=${cursor}` : ''}`)).body;
      items.push(...r.items);
      cursor = r.nextCursor;
      if (!cursor) return items;
    }
    throw new Error('المؤشر ما خلّص');
  };
  const at = (min) => new Date(Date.parse(T0) + min * 60_000).toISOString();
  const hermes = 'token:hermes#aaaa1111';
  const claude = 'token:claude-board#bbbb2222';
  let pid;
  const piece = async (n, type, madeBy, { min = 0, product = pid, clean = null, state = 'ready' } = {}) =>
    (await pool.query("INSERT INTO piece (product_id, type, source, drive_url, made_by, created_at, clean, state) VALUES ($1, $2, 'real', $3, $4, $5, $6, $7) RETURNING seq", [product, type, `https://drive.google.com/file/d/ready${n}/view`, madeBy, at(min), clean, state])).rows[0].seq;
  const job = async (type, ref, takenBy, min) =>
    (await pool.query("INSERT INTO job (type, status, role, ref, put_by, taken_by, taken_at, heartbeat_at, finished_at, drive_url) VALUES ($1, 'done', 'claude', $2, 'test', $3, $4, $4, $4, 'https://drive.google.com/file/d/jobdone/view') RETURNING id", [type, ref, takenBy, at(min)])).rows[0].id;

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
    const { createVault } = await import('../server/vault.mjs');
    const { createImporter } = await import('../server/importer.mjs');
    const { createAdSync } = await import('../server/adsync.mjs');
    const { createReady } = await import('../server/ready.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    settings = createSettings({ pool, ttlMs: 0 });
    await settings.set('ready.callsPerMinute', 600, 'test'); // الاختبارات بتنادي كتير: الحد الحقيقي بيتجرّب باختبار لحاله
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const readyTypes = JSON.parse(await readFile(new URL('../server/readytypes.json', import.meta.url), 'utf8'));
    const pieceTypes = JSON.parse(await readFile(new URL('../server/piecetypes.json', import.meta.url), 'utf8'));
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    // صفحة بحجم 3 عشان نمتحن المؤشر بدون مئات الصفوف
    const ready = createReady({ pool, types: { ...readyTypes, pageSize: 3 }, pieceTypes, settings });
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), ready });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    key = (await j('POST', '/api/tokens', { name: 'media-buyer-ready', scopes: ['ready:read'] })).body.token;
    keyNoScope = (await j('POST', '/api/tokens', { name: 'other', scopes: ['pieces:read'] })).body.token;
    pid = (await pool.query("INSERT INTO product (code, name, kind) VALUES ('RDY01', 'منتج جاهز', 'exact') RETURNING id")).rows[0].id;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('مطفي لحد المفتاح: بلا مفتاح 401، جلسة أحمد (كوكي) 403، مفتاح بلا ready:read 403، وبترويسة بس', async () => {
    expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { token: null })).status).toBe(401);
    expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { token: null, cookieAuth: true })).status).toBe(403);
    expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { token: keyNoScope })).status).toBe(403);
    expect((await get(`/api/v1/mashhad/ready?doer=hermes&since=2026-01-01&token=${key}`, { token: null })).status).toBe(401); // المفتاح بالرابط ما بينفع
    const ok = await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01');
    expect(ok.status).toBe(200);
    expect(ok.cache).toBe('no-store');
    expect(ok.body).toEqual({ schema: 'mashhad-ready.v1', items: [], nextCursor: null });
  });

  it('قراءة بس، والمدخلات صارمة: since ضروري، منفّذ معروف، بلا باراميتر غريب', async () => {
    const w = await fetch(base + '/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{}' });
    expect(w.status).toBe(405);
    for (const q of ['doer=hermes', 'since=2026-01-01', 'doer=nobody&since=2026-01-01', 'doer=hermes&since=nope', 'doer=hermes&since=2026-01-01&limit=5', 'doer=hermes&doer=claude&since=2026-01-01', 'doer=hermes&since=2026-01-01&cursor=%7Bnot', 'doer=hermes&since=2026-01-01&cursor=' + 'a'.repeat(400)]) {
      const r = await get(`/api/v1/mashhad/ready?${q}`);
      expect(r.status, q).toBe(400);
      expect(r.body).toEqual({ error: 'bad_request' });
    }
  });

  it('كل منفّذ بيشوف شغله هو، والعنصر number وkind وproductCode بس', async () => {
    const h1 = await piece(1, 'hook_related', hermes, { min: 1 });
    const c1 = await piece(2, 'product_clip', claude, { min: 2 });
    const v1 = await piece(3, 'voiceover', claude, { min: 3 });
    await piece(4, 'ending', hermes, { min: 4 }); // نهاية: مش من الأنواع المفتوحة
    await piece(5, 'hook_related', hermes, { min: 5, clean: false }); // عليها كتابة: ما بتطلع
    await piece(6, 'hook_related', hermes, { min: 6, state: 'retired' }); // انسحبت
    await piece(7, 'hook_related', hermes, { min: 7, product: null }); // عنقود «عام»: بلا رمز منتج
    await piece(8, 'hook_related', EMAIL, { min: 8 }); // من أحمد مش من منفّذ
    await piece(9, 'hook_related', 'token:hermes-other#cccc3333', { min: 9 }); // مفتاح باسم تاني ما بيدخل باسم هيرمز
    await piece(10, 'hook_related', 'token:hermesXother#dddd4444', { min: 10 }); // LIKE مهروب: ما بتخدع النمط
    const h = { items: await drain('hermes') };
    expect(h.items).toEqual([{ number: `P${h1}`, kind: 'hook', productCode: 'RDY01' }]);
    expect(Object.keys(h.items[0]).sort()).toEqual(['kind', 'number', 'productCode']);
    const c = { items: await drain('claude') };
    expect(c.items).toEqual([{ number: `P${c1}`, kind: 'clip', productCode: 'RDY01' }, { number: `P${v1}`, kind: 'voice', productCode: 'RDY01' }]);
    expect((await get('/api/v1/mashhad/ready?doer=muse&since=2026-01-01')).body.items).toEqual([]); // ميوز: ما إلو قناة لسا
  });

  it('الفيديو النهائي رقمه المنتج_V001 ومونتاجه خلص، والسيناريو برقم شغلته، والمرجع الغلط بيتشال', async () => {
    const mj = await job('montage', 'combo-RDY01-1', claude, 20);
    await pool.query("INSERT INTO combo (product_id, recipe_key, rank, batch, score, state, job_id, made_by) VALUES ($1, $2, 1, 1, 50, 'review', $3, 'test')", [pid, 'a'.repeat(64), mj]);
    await pool.query("INSERT INTO combo (product_id, recipe_key, rank, batch, score, state, job_id, made_by) VALUES ($1, $2, 2, 1, 50, 'planned', NULL, 'test')", [pid, 'b'.repeat(64)]); // لسا ما انعمل
    const sj = await job('scenario', 'RDY01-S1', claude, 21);
    await pool.query("INSERT INTO scenario_text (job_id, product_id, body) VALUES ($1, $2, 'نص')", [sj, pid]);
    const bj = await job('scenario', 'ref with spaces!', claude, 22);
    await pool.query("INSERT INTO scenario_text (job_id, product_id, body) VALUES ($1, $2, 'نص')", [bj, pid]);
    const items = await drain('claude');
    expect(items.slice(-2)).toEqual([{ number: 'RDY01_V001', kind: 'video', productCode: 'RDY01' }, { number: 'RDY01-S1', kind: 'scenario', productCode: 'RDY01' }]);
    expect(items.some((i) => i.number.includes(' '))).toBe(false);
    expect((await drain('hermes')).some((i) => i.kind === 'video')).toBe(false);
  });

  it('since بيقصّ (يوم بعمّان أو لحظة)، شامل اللحظة نفسها', async () => {
    expect(await drain('claude', '2027-01-01')).toEqual([]);
    // since بلحظة القطعة التالتة: هي وكل اللي بعدها
    expect((await drain('claude', at(3))).map((i) => i.kind)).toEqual(['voice', 'video', 'scenario']);
    // يوم بتوقيت عمّان: بداية يوم 2026-12-02 بعمّان = 2026-12-01T21:00Z، بعد كل القطع (دقايق من 10:00Z)
    expect(await drain('claude', '2026-12-02')).toEqual([]);
    expect((await drain('claude', '2026-12-01')).length).toBeGreaterThan(0);
  });

  it('المؤشر بيمشي بصفحات 3 عناصر ومربوط بنفس المنفّذ وsince', async () => {
    for (let i = 0; i < 5; i++) await piece(100 + i, 'hook_related', hermes, { min: 30 + i });
    const first = (await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01')).body;
    expect(first.items.length).toBe(3);
    expect(typeof first.nextCursor).toBe('string');
    const second = (await get(`/api/v1/mashhad/ready?doer=hermes&since=2026-01-01&cursor=${first.nextCursor}`)).body;
    expect(second.items.length).toBeGreaterThan(0);
    expect(new Set([...first.items, ...second.items].map((i) => i.number)).size).toBe(first.items.length + second.items.length); // بلا تكرار
    expect((await drain('hermes')).length).toBe(6); // 1 + الـ5 الجداد، بلا نقص
    // مؤشر من منفّذ تاني أو since تاني: مرفوض
    expect((await get(`/api/v1/mashhad/ready?doer=claude&since=2026-01-01&cursor=${first.nextCursor}`)).status).toBe(400);
    expect((await get(`/api/v1/mashhad/ready?doer=hermes&since=2026-02-01&cursor=${first.nextCursor}`)).status).toBe(400);
  });

  it('رتبة 1000 وفوق ما بتنقص ولا بتتصادم مع 100، والسيناريو برمز مش من المنتج أو بمرجع غريب ما بيطلع', async () => {
    const p2 = (await pool.query("INSERT INTO product (code, name, kind) VALUES ('RNK02', 'منتج ثاني', 'exact') RETURNING id")).rows[0].id;
    for (const rank of [100, 1000]) {
      const mj = await job('montage', `combo-RNK02-${rank}`, claude, 40 + (rank === 1000 ? 1 : 0));
      await pool.query("INSERT INTO combo (product_id, recipe_key, rank, batch, score, state, job_id, made_by) VALUES ($1, $2, $3, 1, 50, 'done', $4, 'test')", [p2, String(rank).padEnd(64, 'c'), rank, mj]);
    }
    const aj = await job('scenario', 'Ahmad-Khalil', claude, 42); // اسم شخص كمرجع: ما بيطلع
    await pool.query("INSERT INTO scenario_text (job_id, product_id, body) VALUES ($1, $2, 'نص')", [aj, p2]);
    const items = await drain('claude', at(40));
    expect(items.map((i) => i.number)).toEqual(['RNK02_V100', 'RNK02_V1000']);
  });

  it('صفوف بنفس اللحظة عبر حدود الصفحات: ولا واحد بيضيع ولا بيتكرر، وصفحة كلها صفوف مشالة بتضل بمؤشر', async () => {
    for (let i = 0; i < 7; i++) await piece(200 + i, 'hook_related', hermes, { min: 60 }); // 7 قطع بنفس الدقيقة، صفحة 3
    const items = await drain('hermes', at(60));
    expect(items.length).toBe(7);
    expect(new Set(items.map((i) => i.number)).size).toBe(7);
    // صفحة كلها صفوف بتنشال (سيناريو بمرجع مش من المنتج): الصفحة فاضية بس المؤشر بيكمّل للقطعة اللي بعدها
    for (let i = 0; i < 3; i++) {
      const sj = await job('scenario', `zzz-${i}`, hermes, 70);
      await pool.query("INSERT INTO scenario_text (job_id, product_id, body) VALUES ($1, $2, 'نص')", [sj, pid]);
    }
    await piece(310, 'hook_related', hermes, { min: 71 });
    const page = (await get(`/api/v1/mashhad/ready?doer=hermes&since=${encodeURIComponent(at(70))}`)).body;
    expect(page.items).toEqual([]);
    expect(typeof page.nextCursor).toBe('string');
    expect((await drain('hermes', at(70))).length).toBe(1);
  });

  it('مؤشر مصنوع بإيد (تاريخ مستحيل، حرف NUL، قبل since) = 400 مش 500', async () => {
    const since = '2026-01-01';
    const sinceIso = parseSince(since);
    const mk = (o) => Buffer.from(JSON.stringify({ d: 'hermes', s: sinceIso, t: '2026-12-01T10:00:00.000000Z', o: 1, k: 'abc', ...o })).toString('base64url');
    for (const o of [{ t: '9999-99-99T99:99:99.000000Z' }, { k: 'a\u0000b' }, { k: 'a b' }, { t: '2025-01-01T00:00:00.000000Z' }, { o: 99 }, { t: '2026-12-01T10:00Z' }]) {
      expect((await get(`/api/v1/mashhad/ready?doer=hermes&since=${since}&cursor=${mk(o)}`)).status, JSON.stringify(o)).toBe(400);
    }
    expect((await get(`/api/v1/mashhad/ready?doer=hermes&since=${since}&cursor=${mk({})}`)).status).toBe(200);
  });

  it('حد النداءات بالدقيقة لكل مفتاح (إعداد): بعده 429، والمفتاح التاني ما بيتأثر', async () => {
    await settings.set('ready.callsPerMinute', 3, 'test');
    try {
      const t = (await j('POST', '/api/tokens', { name: 'limited', scopes: ['ready:read'] })).body.token;
      const codes = [];
      for (let i = 0; i < 5; i++) codes.push((await get('/api/v1/mashhad/ready?doer=hermes&since=2027-01-01', { token: t })).status);
      expect(codes).toEqual([200, 200, 200, 429, 429]);
      const other = (await j('POST', '/api/tokens', { name: 'unlimited-other', scopes: ['ready:read'] })).body.token;
      expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2027-01-01', { token: other })).status).toBe(200);
    } finally {
      await settings.set('ready.callsPerMinute', 600, 'test');
    }
  });

  it('المفتاح الملغى بيوقف الباب فوراً', async () => {
    const t = (await j('POST', '/api/tokens', { name: 'to-revoke', scopes: ['ready:read'] })).body;
    expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { token: t.token })).status).toBe(200);
    expect((await fetch(`${base}/api/tokens/${t.id}`, { method: 'DELETE', headers: { cookie, origin: base } })).status).toBe(200);
    expect((await get('/api/v1/mashhad/ready?doer=hermes&since=2026-01-01', { token: t.token })).status).toBe(401);
  });
});
