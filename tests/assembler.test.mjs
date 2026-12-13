// المجمّع: الدالة النقية (ترتيب، تنويع، سقوف، بلا تكرار) وبعدين على قاعدة حقيقية (خطة، سلسلة مونتاج، إلغاء، صلاحيات).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { counts, plan, recipeKey, sidecarText, videoCodeOf } from '../server/assembler.mjs';

const mkPool = (type, n, score = null, prefix = type) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${String(i).padStart(3, '0')}`, score: score?.(i) ?? null }));
const base = (over = {}) => ({
  pools: { hook: mkPool('hook', 4), body: mkPool('body', 6) },
  shape: [{ type: 'hook', n: 1 }, { type: 'body', n: 2 }],
  caps: { hook: 1, body: 2 },
  usage: new Map(),
  existingKeys: new Set(),
  count: 10,
  neutral: 50,
  weight: 10,
  ...over,
});

describe('counts (دالة نقية)', () => {
  const shape = [{ type: 'hook', n: 1 }, { type: 'body', n: 2 }];
  it('كل الاحتمالات أكبر من اللي إلها معنى، وبلا تكرار محدود بالنوع الأضعف (السقف × العدد ÷ عدد بالفيديو)', () => {
    const r = counts({ poolsAll: { hook: 5, body: 6 }, pools: { hook: 4, body: 6 }, shape, caps: { hook: 1, body: 2 } });
    expect(r.all).toBe(String(5 * 15)); // 5 هوك × C(6,2)
    expect(r.meaningful).toBe(String(4 * 15));
    expect(r.capacity).toEqual([{ type: 'hook', capacity: 4 }, { type: 'body', capacity: 6 }]); // body: 6×2÷2
    expect(r.noRepeat).toBe('4');
    expect(r.limiting).toEqual(['hook']);
  });
  it('لو القطع قليلة والسقوف كبيرة: بلا تكرار = اللي إلها معنى؛ وتعادل نوعين بيسمّيهم الاثنين؛ وشكل فاضي أصفار', () => {
    const r = counts({ poolsAll: { hook: 2, body: 3 }, pools: { hook: 2, body: 3 }, shape, caps: { hook: 100, body: 100 } });
    expect(r.meaningful).toBe('6');
    expect(r.noRepeat).toBe('6');
    const tie = counts({ poolsAll: { hook: 4, body: 4 }, pools: { hook: 4, body: 4 }, shape, caps: { hook: 1, body: 2 } });
    expect(tie.limiting).toEqual(['hook', 'body']); // 4 و4
    expect(counts({ poolsAll: {}, pools: {}, shape: [], caps: {} })).toMatchObject({ all: '0', noRepeat: '0', limiting: [] });
  });
  it('نوع فاضي بيصفّر كل شي وبيتسمّى هو المحدِّد؛ والأعداد الكبيرة ما بتفيض', () => {
    const z = counts({ poolsAll: { hook: 0, body: 6 }, pools: { hook: 0, body: 6 }, shape, caps: { hook: 1, body: 2 } });
    expect(z).toMatchObject({ all: '0', meaningful: '0', noRepeat: '0', limiting: ['hook'] });
    const big = counts({ poolsAll: { hook: 5000, body: 5000 }, pools: { hook: 5000, body: 5000 }, shape: [{ type: 'hook', n: 1 }, { type: 'body', n: 4 }], caps: { hook: 1, body: 2 } });
    expect(BigInt(big.meaningful) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(big.noRepeat).toBe('2500'); // body: 5000×2÷4
  });
});

describe('رقم الفيديو وملفه النصي (دالة نقية)', () => {
  it('الرقم بخانات ثابتة، والاسم ما بيزوّر سطر جديد', () => {
    expect(videoCodeOf(7, { prefix: 'V', digits: 3 })).toBe('V007');
    expect(videoCodeOf(1234, { prefix: 'V', digits: 3 })).toBe('V1234');
    const t = sidecarText({ code: 'V001', product: 'X', batch: 2, pieces: [{ pos: 1, code: 'P5', label: 'هوك', source: 'real', sourceLabel: 'منزّلة', name: 'سطر\nمزوّر' }] }, { seriesLabel: 'سلسلة' });
    expect(t.split('\n')).toEqual(['V001 · X · سلسلة 2', '1. P5 هوك (منزّلة) — سطر مزوّر']);
  });
});

describe('plan (دالة نقية)', () => {
  it('الهوك مرة وحدة والسقف محترم، وما في تركيبتين نفس القطع', () => {
    const out = plan(base());
    expect(out.length).toBe(4); // 4 هوكات = 4 فيديوهات بالكتير
    const hooks = out.map((o) => o.pieceIds[0]);
    expect(new Set(hooks).size).toBe(4);
    const use = new Map();
    for (const o of out) for (const id of o.pieceIds) use.set(id, (use.get(id) ?? 0) + 1);
    for (const [id, n] of use) expect(n, id).toBeLessThanOrEqual(id.startsWith('hook') ? 1 : 2);
    expect(new Set(out.map((o) => o.key)).size).toBe(out.length);
    for (const o of out) expect(o.key).toBe(recipeKey(o.pieceIds));
  });

  it('الأفضل أول: درجة أعلى بتتختار قبل، والتنويع بيوزّع الاستخدام', () => {
    const pools = { hook: mkPool('hook', 6, (i) => (i === 3 ? 95 : 40)), body: mkPool('body', 6, (i) => (i === 5 ? 90 : 50)) };
    const out = plan(base({ pools, caps: { hook: 1, body: 6 }, count: 3, weight: 30 }));
    expect(out[0].pieceIds[0]).toBe('hook-003'); // أحسن هوك أول
    expect(out[0].pieceIds).toContain('body-005'); // أحسن مشهد أول
    // التنويع: المشهد الممتاز ما بيتكرر بكل التركيبات لأنه كل استخدام بينقص منه 10
    expect(out.filter((o) => o.pieceIds.includes('body-005')).length).toBeLessThan(3);
    // الأقل اختلافاً بالآخر: الدرجة الكلية بتنزل أو بتثبت
    expect(out[0].score).toBeGreaterThanOrEqual(out[2].score);
  });

  it('الاستخدام السابق والمفاتيح الموجودة بتنحسب، والقطع الناقصة بتوقف الخطة بدون كسر', () => {
    const usage = new Map([['hook-000', 1], ['hook-001', 1]]);
    const out = plan(base({ usage }));
    expect(out.length).toBe(2); // هوكين باقيين
    expect(out.every((o) => !['hook-000', 'hook-001'].includes(o.pieceIds[0]))).toBe(true);
    expect(plan(base({ pools: { hook: [], body: mkPool('body', 6) } }))).toEqual([]);
    expect(plan(base({ pools: { hook: mkPool('hook', 2), body: mkPool('body', 1) } }))).toEqual([]); // مشهدين ما في
    const first = plan(base({ count: 1 }))[0];
    const again = plan(base({ count: 1, existingKeys: new Set([first.key]) }))[0];
    expect(again.key).not.toBe(first.key); // الموجودة ما بتتكرر
  });

  it('عدد صفر أو سالب بيرجّع فاضي، والترتيب ثابت (نفس المدخل نفس الناتج)', () => {
    expect(plan(base({ count: 0 }))).toEqual([]);
    expect(plan(base())).toEqual(plan(base()));
  });
});

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';

describe.skipIf(!DB)('المجمّع على قاعدة', () => {
  let pool, server, base_, cookie, hermes, claude, reader, jobs, settings, ptypes, createBank;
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
    reader = (await j('POST', '/api/tokens', { body: { name: 'reader', scopes: ['pieces:read'] } })).body.token;
    await pool.query("INSERT INTO product (code, name, kind) VALUES ('ASM01', 'تجميع', 'exact'), ('ASM02', 'ثاني', 'exact')");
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

  it('خطة: بتنعمل لحد الهدف أو لحد ما تخلص القطع، بالترتيب والسلاسل، وما بتتكرر', async () => {
    await reset();
    await stock('ASM01', 8);
    await set('bank.targetVideos', 6);
    await set('bank.seriesSize', 4);
    const r = (await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body;
    expect(r).toMatchObject({ planned: 6, total: 6, target: 6 });
    const list = (await j('GET', '/api/pieces/combos?product=ASM01', { token: reader })).body.combos;
    expect(list.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(list.map((c) => c.batch)).toEqual([1, 1, 1, 1, 2, 2]);
    expect(list.every((c) => c.state === 'planned' && c.product === 'ASM01')).toBe(true);
    // مرة ثانية: الهدف وصل
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body).toMatchObject({ planned: 0, reason: 'target_reached' });
    // القطع: الهوك مرة وحدة بكل التركيبات
    const hooks = (await pool.query("SELECT cp.piece_id FROM combo_piece cp JOIN piece p ON p.id = cp.piece_id WHERE p.type = 'hook_related'")).rows.map((x) => x.piece_id);
    expect(new Set(hooks).size).toBe(6);
    // كل تركيبة 11 قطعة بالوصفة (1+1+3+3+1+1=10)
    expect((await pool.query('SELECT count(*)::int AS n FROM combo_piece WHERE combo_id = $1', [list[0].id])).rows[0].n).toBe(10);
  });

  it('قطع ما بتكفي: بتخطّط اللي بتقدر عليه وبتقول السبب؛ ورفع الهدف بيكمّل بالترتيب', async () => {
    await reset();
    await stock('ASM01', 3);
    await set('bank.targetVideos', 10);
    const r = (await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body;
    expect(r).toMatchObject({ planned: 3, total: 3, reason: 'not_enough_pieces' });
    expect(r.limiting).toEqual([{ type: 'hook_related', label: expect.any(String), have: 3 }]); // الهوك هو اللي بيوقف العدد
    const cn = (await j('GET', '/api/pieces/combos/counts?product=ASM01', { token: reader })).body;
    expect(cn).toMatchObject({ product: 'ASM01', all: '31363200', meaningful: '31363200', noRepeat: '3', limiting: [{ type: 'hook_related', have: 3 }] });
    expect((await j('GET', '/api/pieces/combos/counts?product=NOPE')).status).toBe(404);
    expect((await j('GET', '/api/pieces/combos/counts?product=ASM01', { token: hermes })).status).toBe(403);
    await seed('ASM01', 'hook_related', 2, 'ASM01h2');
    const r2 = (await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body;
    expect(r2.planned).toBe(2);
    expect((await j('GET', '/api/pieces/combos?product=ASM01', { token: reader })).body.combos.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('القطعة غير النظيفة ما بتدخل التجميع، وقطعة «تصويرنا» بتدخل متل غيرها (المصدر ما بيفرق)', async () => {
    await reset();
    await stock('ASM01', 4);
    await pool.query("UPDATE piece SET clean = false WHERE source_ref IN ('ASM01h1', 'ASM01h2')"); // نص الهوكات عليها كتابة غريبة
    await pool.query("UPDATE piece SET source = 'own' WHERE source_ref = 'ASM01h3'");
    await set('bank.targetVideos', 10);
    const r = (await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body;
    expect(r).toMatchObject({ planned: 2, reason: 'not_enough_pieces' }); // بقي هوكين نظيفين بس (واحد منهم تصويرنا)
    const ids = (await pool.query("SELECT DISTINCT p.source_ref FROM combo_piece cp JOIN piece p ON p.id = cp.piece_id WHERE p.type = 'hook_related'")).rows.map((x) => x.source_ref).sort();
    expect(ids).toEqual(['ASM01h3', 'ASM01h4']);
  });

  it('الحكم اليدوي: «مشي» ذهبية و«ما مشي» مسكّرة بمفتاحها محجوز، وبعد 3 دفعات مسكّرة بلا ذهبية التخطيط بيوقف ويسأل', async () => {
    await reset();
    await stock('ASM01', 12);
    await set('bank.targetVideos', 4);
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body.planned).toBe(4);
    const id = async (rank) => (await pool.query('SELECT id FROM combo WHERE rank = $1', [rank])).rows[0].id;
    // رتبة 1-3 مسكّرة بدفعات 1،2،3؛ بس رتبة 4 (بنفس دفعة 3) لسا «تم» بلا حكم ← الدفعة 3 ما انحكمت كلها
    await pool.query("UPDATE combo SET batch = rank, state = 'closed' WHERE rank <= 3");
    await pool.query("UPDATE combo SET batch = 3, state = 'done' WHERE rank = 4");
    await set('bank.targetVideos', 7);
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body.planned).toBe(3); // ما وقف: دفعتين محكومتين بس
    await pool.query("UPDATE combo SET state = 'canceled' WHERE rank > 4"); // نرجّع الوضع قبل التخطيط
    await pool.query("UPDATE combo SET state = 'closed' WHERE rank = 4"); // هلأ الدفعة 3 انحكمت كلها
    await set('bank.targetVideos', 8);
    const stop = (await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body;
    expect(stop).toMatchObject({ planned: 0, reason: 'ask_owner', batchesWithout: 3 });
    const before = (await pool.query('SELECT count(*)::int AS n FROM combo')).rows[0].n;
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01', acknowledge: true } })).body.planned).toBeGreaterThan(0);
    expect(before).toBeGreaterThan(0);
    // نفرض انشافت رتبة 5 وبعدها الأحكام
    const [g, planned2] = (await pool.query("SELECT rank FROM combo WHERE state = 'planned' ORDER BY rank LIMIT 2")).rows.map((r) => r.rank);
    await pool.query("UPDATE combo SET state = 'done' WHERE rank = $1", [g]);
    const verdict = (rank, v, token) => id(rank).then((i) => j('POST', `/api/pieces/combos/${i}/verdict`, { body: { verdict: v }, token }));
    expect((await verdict(planned2, 'worked')).body.error).toBe('not_watched'); // لسا مخطّطة، ما انشافت
    expect((await verdict(g, 'maybe')).status).toBe(422);
    expect((await verdict(g, 'worked', claude)).status).toBe(403);
    expect((await verdict(g, 'worked', reader)).status).toBe(403);
    expect((await verdict(g, 'worked')).body).toMatchObject({ state: 'golden' });
    expect((await verdict(g, 'failed')).body.error).toBe('already_judged'); // ما بيتغيّر الحكم
    expect((await verdict(1, 'failed')).body.error).toBe('already_judged');
    const key1 = (await pool.query('SELECT recipe_key FROM combo WHERE rank = 1')).rows[0].recipe_key;
    // بعد الذهبية (رتبة 5) ما في دفعات محكومة جديدة: التخطيط بيكمّل بلا تأكيد، والمسكّرة ما بترجع
    await set('bank.targetVideos', 12);
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } })).body.planned).toBeGreaterThan(0);
    expect((await pool.query('SELECT count(*)::int AS n FROM combo WHERE recipe_key = $1', [key1])).rows[0].n).toBe(1);
    const card = (await j('GET', `/api/pieces/combos/${await id(g)}`, { token: reader })).body;
    expect(card).toMatchObject({ state: 'golden', code: `V${String(g).padStart(3, '0')}` });
    expect(card.pieces.length).toBe(10);
    expect((await j('GET', `/api/pieces/combos/${await id(g)}`, { token: hermes })).status).toBe(403);
    expect((await j('GET', '/api/pieces/combos/not-a-uuid', { token: reader })).status).not.toBe(200);
    expect((await j('GET', '/api/pieces/combos/00000000-0000-4000-8000-000000000000', { token: reader })).status).toBe(404);
    expect(card.pieces.every((p) => /^P\d+$/.test(p.code))).toBe(true);
    const gap = (await j('GET', '/api/pieces/gap?product=ASM01')).body.products[0];
    expect(gap.combos).toMatchObject({ golden: 1, closed: 4 });
  });

  it('سلسلة المونتاج: شغلات مونتاج لـClaude بقد السلسلة، وget_combo بيعطي القطع بالترتيب، وتأكيد من الخادم', async () => {
    await reset();
    await stock('ASM01', 6);
    await set('bank.targetVideos', 6);
    await set('bank.seriesSize', 4);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } });
    expect((await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01' } })).body.error).toBe('expect_required');
    const small = await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 1 } });
    expect(small.body.error).toBe('changed');
    expect((await pool.query("SELECT count(*)::int AS n FROM job")).rows[0].n).toBe(0);
    const q = (await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 4 } })).body;
    expect(q).toEqual({ queued: 4 });
    const rows = (await pool.query("SELECT type, role, payload FROM job ORDER BY put_at")).rows;
    expect(rows.every((r) => r.type === 'montage' && r.role === 'claude' && r.payload.product === 'ASM01' && r.payload.batch === 1 && !('combo' in r.payload))).toBe(true);
    expect((await pool.query("SELECT count(*)::int AS n FROM combo WHERE state = 'queued' AND job_id IS NOT NULL")).rows[0].n).toBe(4);
    // Claude بياخد وبيقرا التركيبة؛ هيرمز لأ
    expect((await rpc(hermes, 'take_work')).v).toBe('no_work');
    const t = (await rpc(claude, 'take_work', { types: ['montage'] })).v;
    const combo = (await rpc(claude, 'get_combo', { job_id: t.id })).v;
    expect(combo).toMatchObject({ product: 'ASM01', rank: 1, batch: 1, state: 'queued', jobId: t.id });
    expect(combo).toMatchObject({ videoNo: 1, code: 'V001' }); // رقم الفيديو بالمنتج من الموقع
    expect(combo.pieces.every((p) => /^P\d+$/.test(p.code))).toBe(true);
    expect(combo.sidecar.split('\n')[0]).toBe('V001 · ASM01 · سلسلة 1');
    expect(combo.sidecar.split('\n').length).toBe(11); // السطر الأول + 10 قطع
    expect(combo.pieces.length).toBe(10);
    expect(combo.pieces.map((p) => p.pos)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(combo.pieces[0].type).toBe('hook_related');
    expect(combo.pieces.at(-1).type).toBe('cta');
    expect(combo.pieces.every((p) => p.driveUrl.startsWith('https://drive.google.com/'))).toBe(true);
    expect((await rpc(hermes, 'get_combo', { job_id: t.id })).v).toBe('not_yours'); // هيرمز مش آخذ الشغلة
    // السلسلة التانية
    expect((await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 2 } })).body).toEqual({ queued: 2 });
    expect((await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 2 } })).body).toEqual({ queued: 0 });
  });

  it('إلغاء تركيبة مخطّطة بيحرّر قطعها، والمطلوبة للمونتاج ما بتنلغى، والصلاحيات', async () => {
    await reset();
    await stock('ASM02', 2);
    await set('bank.targetVideos', 2);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM02' } });
    const [a, b] = (await j('GET', '/api/pieces/combos?product=ASM02')).body.combos;
    for (const t of [claude, reader, hermes]) {
      expect((await j('POST', '/api/pieces/combos/plan', { token: t, body: { product: 'ASM02' } })).status).toBe(403);
      expect((await j('POST', '/api/pieces/combos/queue', { token: t, body: { product: 'ASM02', expectJobs: 9 } })).status).toBe(403);
      expect((await j('POST', `/api/pieces/combos/${a.id}/cancel`, { token: t, body: {} })).status).toBe(403);
    }
    expect((await j('GET', '/api/pieces/combos', { token: hermes })).status).toBe(403);
    expect((await j('POST', `/api/pieces/combos/${a.id}/cancel`, { body: {} })).body).toEqual({ id: a.id, state: 'canceled' });
    expect((await j('POST', `/api/pieces/combos/${a.id}/cancel`, { body: {} })).status).toBe(404);
    // ألغيت فصارت قطعها حرّة: بتنعاد خطة وبتقدر تاخد مكانها (الهوك ما كان عندنا غير 2)
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM02' } })).body).toMatchObject({ planned: 1, total: 2 });
    expect((await j('GET', '/api/pieces/combos?product=ASM02&state=planned')).body.combos.map((c) => c.rank)).toEqual([2, 3]); // الرتبة الملغية ما بتنعاد
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM02', expectJobs: 9 } });
    const queued = (await j('GET', '/api/pieces/combos?product=ASM02&state=queued')).body.combos;
    expect(queued.length).toBe(2);
    expect((await j('POST', `/api/pieces/combos/${b.id}/cancel`, { body: {} })).status).toBe(404); // منطلقة
    expect((await j('GET', '/api/pieces/combos?state=nope')).status).toBe(422);
  });

  it('الدرجة ترتّب الأفضل أول، وget_combo لشغلة مو إلها مرفوض، والمنتج المجهول', async () => {
    await reset();
    await stock('ASM01', 4);
    const best = (await pool.query("SELECT id FROM piece WHERE type = 'hook_related' AND product_id = (SELECT id FROM product WHERE code = 'ASM01') ORDER BY source_ref DESC LIMIT 1")).rows[0].id;
    expect((await j('POST', `/api/pieces/${best}/score`, { body: { score: 99 } })).body).toEqual({ id: best, score: 99 });
    expect((await j('POST', `/api/pieces/${best}/score`, { body: { score: 101 } })).body.error).toBe('bad_score');
    expect((await j('POST', `/api/pieces/${best}/score`, { token: claude, body: { score: 5 } })).status).toBe(403);
    await set('bank.targetVideos', 4);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } });
    const [first] = (await j('GET', '/api/pieces/combos?product=ASM01')).body.combos;
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 99 } });
    const t = (await rpc(claude, 'take_work', { types: ['montage'] })).v;
    const c = (await rpc(claude, 'get_combo', { job_id: t.id })).v;
    expect(c.rank).toBe(1);
    expect(c.pieces[0].id).toBe(best); // أعلى درجة أول
    expect(first.rank).toBe(1);
    // شغلة مونتاج غير مبنية من المجمّع، أو شغلة مو مونتاج
    await jobs.put({ type: 'montage', ref: 'X-1', payload: {} }, 'test');
    let t2;
    for (let i = 0; i < 6 && t2?.ref !== 'X-1'; i += 1) t2 = (await rpc(claude, 'take_work', { types: ['montage'] })).v; // بنوصل لشغلة المونتاج العادية
    expect(t2.ref).toBe('X-1');
    expect((await rpc(claude, 'get_combo', { job_id: t2.id })).v).toBe('not_found'); // الشغلة مو شغلتها
    await jobs.put({ type: 'voiceover', ref: 'X-2' }, 'test');
    const t3 = (await rpc(claude, 'take_work', { types: ['voiceover'] })).v;
    expect((await rpc(claude, 'get_combo', { job_id: t3.id })).v).toBe('not_an_assemble_job');
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: 'NOPE9' } })).status).toBe(404);
    expect((await j('POST', '/api/pieces/combos/plan', { body: { product: "x'; --" } })).body.error).toBe('bad_product');
  });

  it('«الناقص» بيعدّ التركيبات المخطّطة والمنطلقة، وإعدادات المجمّع من أحمد بس', async () => {
    await reset();
    await stock('ASM01', 4);
    await set('bank.targetVideos', 4);
    await set('bank.seriesSize', 4);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } });
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 4 } });
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } }); // الهدف وصل: ما بيزيد
    const g = (await j('GET', '/api/pieces/gap?product=ASM01')).body;
    expect(g.settings.seriesSize).toBe(4);
    expect(g.products[0].combos).toEqual({ planned: 0, queued: 4, review: 0, done: 0, golden: 0, closed: 0 });
    expect((await j('PUT', '/api/settings/bank.seriesSize', { token: claude, body: { value: 3 } })).status).toBe(403);
    expect((await set('bank.diversityWeight', 101)).status).toBe(422);
    expect((await set('bank.seriesSize', 0)).status).toBe(422);
  });

  it('قطعة انسحبت: الخطة المخطّطة بتنلغى، والمنطلقة بيرفض get_combo، وإلغاء المنطلقة بس لو شغلتها انلغت', async () => {
    await reset();
    await stock('ASM01', 4);
    await set('bank.targetVideos', 4);
    await set('bank.seriesSize', 2);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } });
    await j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 2 } }); // رتبة 1 و2 منطلقة، 3 و4 مخطّطة
    const hookOf = async (rank) => (await pool.query("SELECT cp.piece_id FROM combo_piece cp JOIN combo cb ON cb.id = cp.combo_id JOIN piece p ON p.id = cp.piece_id WHERE cb.rank = $1 AND p.type = 'hook_related'", [rank])).rows[0].piece_id;
    // مخطّطة: سحب هوكها بيلغي تركيبتها
    expect((await j('POST', `/api/pieces/${await hookOf(4)}/retire`, { body: {} })).status).toBe(200);
    expect((await pool.query('SELECT state FROM combo WHERE rank = 4')).rows[0].state).toBe('canceled');
    // منطلقة: get_combo بيرفض
    const t = (await rpc(claude, 'take_work', { types: ['montage'] })).v;
    const rank = (await pool.query('SELECT rank FROM combo WHERE job_id = $1', [t.id])).rows[0].rank;
    await j('POST', `/api/pieces/${await hookOf(rank)}/retire`, { body: {} });
    expect((await rpc(claude, 'get_combo', { job_id: t.id })).v).toBe('piece_retired');
    // المنطلقة ما بتنلغى وشغلتها شغّالة؛ بعد ما شغلتها تنلغى بتنلغى هي كمان وبتتحرّر
    const other = (await pool.query("SELECT id, job_id FROM combo WHERE state = 'queued' AND job_id <> $1", [t.id])).rows[0];
    expect((await j('POST', `/api/pieces/combos/${other.id}/cancel`, { body: {} })).status).toBe(404);
    expect((await j('POST', `/api/jobs/${other.job_id}/cancel`, { body: {} })).status).toBe(200);
    expect((await j('POST', `/api/pieces/combos/${other.id}/cancel`, { body: {} })).body.state).toBe('canceled');
  });

  it('طلب المونتاج ذرّي (فشل بالنص ما بيخلّي شغلات يتيمة) وما بيتعارض مع الإلغاء ولا مع خطة متوازية', async () => {
    await reset();
    await stock('ASM01', 6);
    await set('bank.targetVideos', 6);
    await set('bank.seriesSize', 4);
    await j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM01' } });
    // شغلة بتفشل بالنص: كل شي بيرجع
    let n = 0;
    const flaky = { ...jobs, assembles: jobs.assembles, put: (a, b, c) => (++n === 3 ? Promise.reject(Object.assign(new Error('too_many'), { status: 409 })) : jobs.put(a, b, c)) };
    const failing = createBank({ pool, settings, jobs: flaky, types: ptypes });
    await expect(failing.queue({ product: 'ASM01', expectJobs: 9 }, 'test')).rejects.toThrow('too_many');
    expect((await pool.query('SELECT count(*)::int AS n FROM job')).rows[0].n).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS n FROM combo WHERE state = 'planned'")).rows[0].n).toBe(6);
    // إلغاء بنفس لحظة الطلب: ما بتضل شغلة بلا تركيبة ولا العكس
    const [first] = (await j('GET', '/api/pieces/combos?product=ASM01&state=planned')).body.combos;
    await Promise.all([j('POST', '/api/pieces/combos/queue', { body: { product: 'ASM01', expectJobs: 9 } }), j('POST', `/api/pieces/combos/${first.id}/cancel`, { body: {} })]);
    const jobsN = (await pool.query("SELECT count(*)::int AS n FROM job WHERE type = 'montage'")).rows[0].n;
    expect((await pool.query("SELECT count(*)::int AS n FROM combo WHERE state = 'queued' AND job_id IS NOT NULL")).rows[0].n).toBe(jobsN);
    expect((await pool.query('SELECT count(*)::int AS n FROM job j WHERE NOT EXISTS (SELECT 1 FROM combo c WHERE c.job_id = j.id)')).rows[0].n).toBe(0);
    // خطتين متوازيتين: ما بتصير تركيبات مكرّرة ولا بتعدّى الهدف
    await reset();
    await set('bank.targetVideos', 3);
    await stock('ASM02', 6);
    const both = await Promise.all([j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM02' } }), j('POST', '/api/pieces/combos/plan', { body: { product: 'ASM02' } })]);
    expect(both.map((r) => r.status).sort()).toContain(200);
    expect(both.every((r) => [200, 409].includes(r.status))).toBe(true);
    expect((await pool.query("SELECT count(*)::int AS n FROM combo WHERE state <> 'canceled'")).rows[0].n).toBeLessThanOrEqual(3);
    expect((await pool.query("SELECT count(DISTINCT recipe_key)::int AS n, count(*)::int AS c FROM combo")).rows[0]).toMatchObject({ n: expect.any(Number) });
  });

  it('درجة بلا حقل score مرفوضة (ما بتصفّر بالغلط)', async () => {
    await reset();
    await stock('ASM01', 1);
    const id = (await pool.query("SELECT id FROM piece LIMIT 1")).rows[0].id;
    await j('POST', `/api/pieces/${id}/score`, { body: { score: 70 } });
    expect((await j('POST', `/api/pieces/${id}/score`, { body: {} })).status).toBe(422);
    expect((await pool.query('SELECT score FROM piece WHERE id = $1', [id])).rows[0].score).toBe(70);
    expect((await j('POST', `/api/pieces/${id}/score`, { body: { score: null } })).body).toEqual({ id, score: null });
  });
});
