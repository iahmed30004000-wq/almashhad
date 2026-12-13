// مزيج البنك و«الناقص»: حساب الناقص من الإعدادات والبيانات، حصة الذكاء الاصطناعي، طلب لقطات فلو (دفعات، بلا تكرار، أحمد بس).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';

describe.skipIf(!DB)('الناقص ومزيج البنك', () => {
  let pool, server, base, cookie, hermes, claude, reader;
  const j = async (method, path, { body, token } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const set = (key, value) => j('PUT', `/api/settings/${key}`, { body: { value } });
  const seed = async (product, type, source, n, tag) => {
    const pr = (await pool.query('SELECT id FROM product WHERE code = $1', [product])).rows[0].id;
    await pool.query("INSERT INTO piece (product_id, type, source, source_ref, from_ms, to_ms, drive_url, made_by) SELECT $1, $2, $3, $4 || g, g, g + 1, 'https://drive.google.com/file/d/' || $4 || g || '/view', 'test' FROM generate_series(1, $5) g", [pr, type, source, tag, n]);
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
    const { createBank } = await import('../server/bank.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const jtypes = JSON.parse(await readFile(new URL('../server/jobtypes.json', import.meta.url), 'utf8'));
    const ptypes = JSON.parse(await readFile(new URL('../server/piecetypes.json', import.meta.url), 'utf8'));
    const jobs = createJobs({ pool, settings, types: jtypes, notify: { send: async () => ({ sent: true }) } });
    const pieces = createPieces({ pool, jobs, types: ptypes });
    const bank = createBank({ pool, settings, jobs, types: ptypes });
    const mcp = createMcp({ jobs, pieces, roles: jtypes.roles });
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), jobs, mcp, pieces, bank });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    hermes = (await j('POST', '/api/jobs/keys', { body: { role: 'hermes' } })).body.token;
    claude = (await j('POST', '/api/jobs/keys', { body: { role: 'claude' } })).body.token;
    reader = (await j('POST', '/api/tokens', { body: { name: 'reader', scopes: ['pieces:read'] } })).body.token;
    await pool.query("INSERT INTO product (code, name, kind) VALUES ('BNK01', 'منتج تجربة', 'exact'), ('BNK02', 'منتج ثاني', 'exact')");
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  const row = (g, p, t) => g.products.find((x) => x.product === p).types.find((x) => x.type === t);

  it('الناقص بالافتراضي: المطلوب = الهدف × عدد بالفيديو ÷ السقف، مقسوم حسب حصة الذكاء الاصطناعي', async () => {
    const g = (await j('GET', '/api/pieces/gap')).body;
    expect(g.settings).toMatchObject({ targetVideos: 200, aiSharePct: 25, flowCreditsPerClip: 24, flowBatch: 8 });
    expect(g.products.map((p) => p.product)).toEqual(['BNK01', 'BNK02']);
    // لقطة فيديو المنتج: 200 فيديو × 3 ÷ سقف 8 = 75 قطعة: 19 ذكاء اصطناعي (25% مقرّبة) و56 حقيقي
    expect(row(g, 'BNK01', 'product_clip')).toMatchObject({ need: 75, needAi: 19, needReal: 56, missingAi: 19, missingReal: 56, credits: 19 * 24 });
    // الهوك مرة وحدة: 200 هوك
    expect(row(g, 'BNK01', 'hook_related')).toMatchObject({ need: 200, cap: 1 });
    // النوع اللي عدده بالفيديو صفر ما بينحسب، والفيديو الخام ما بينحسب
    expect(g.products[0].types.map((t) => t.type)).not.toContain('hook_unrelated');
    expect(g.products[0].types.map((t) => t.type)).not.toContain('raw_related');
    expect(g.products[0].action).toBe('queue_flow'); // البنك فاضي: حصة الذكاء الاصطناعي تحت المطلوب
  });

  it('الموجود بينخصم، والإعدادات بتغيّر الحساب فوراً (ما في رقم بالكود)', async () => {
    await seed('BNK01', 'product_clip', 'real', 6, 'pcr');
    await seed('BNK01', 'product_clip', 'ai', 4, 'pca');
    expect((await set('bank.capProductClip', 15)).status).toBe(200); // 200×3÷15 = 40
    expect((await set('bank.aiSharePct', 50)).status).toBe(200);
    expect((await set('bank.flowCreditsPerClip', 30)).status).toBe(200);
    const g = (await j('GET', '/api/pieces/gap?product=bnk01')).body;
    expect(g.products.length).toBe(1);
    expect(row(g, 'BNK01', 'product_clip')).toMatchObject({ need: 40, needAi: 20, needReal: 20, haveReal: 6, haveAi: 4, missingReal: 14, missingAi: 16, credits: 16 * 30 });
    // رجّع الافتراضيات
    for (const [k, v] of [['bank.capProductClip', 8], ['bank.aiSharePct', 25], ['bank.flowCreditsPerClip', 24]]) await set(k, v);
  });

  it('قطعة مسحوبة أو «عام» ما بتنحسب، ومنتج مجهول رمزه غلط مرفوض', async () => {
    await pool.query("UPDATE piece SET state = 'retired' WHERE source = 'ai'");
    const g = (await j('GET', '/api/pieces/gap?product=BNK01')).body;
    expect(row(g, 'BNK01', 'product_clip').haveAi).toBe(0);
    expect((await j('GET', '/api/pieces/gap?product=%27%3B--')).status).toBe(422);
    expect((await j('GET', '/api/pieces/gap?product=NOPE')).body.products).toEqual([]);
  });

  it('الصلاحيات: قراءة الناقص لمفتاح Claude أو pieces:read، هيرمز لأ؛ طلب فلو لجلسة أحمد بس', async () => {
    expect((await j('GET', '/api/pieces/gap', { token: claude })).status).toBe(200);
    expect((await j('GET', '/api/pieces/gap', { token: reader })).status).toBe(200);
    expect((await j('GET', '/api/pieces/gap', { token: hermes })).status).toBe(403);
    for (const t of [claude, reader, hermes]) expect((await j('POST', '/api/pieces/queue-flow', { token: t, body: {} })).status).toBe(403);
  });

  it('طلب فلو: شغلات «لقطات» بدفعات، بقد الناقص بعد اللي بالطريق، وبلا تكرار بالضغطة الثانية', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await set('bank.targetVideos', 24); // product_clip: 24×3÷8 = 9 قطعة، AI = round(2.25) = 2
    await set('bank.flowBatch', 1);
    const first = (await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 9999 } })).body;
    const g1 = (await j('GET', '/api/pieces/gap?product=BNK01')).body.products[0];
    const clips = (await pool.query("SELECT payload FROM job WHERE type = 'flow_clip' ORDER BY put_at")).rows.map((r) => r.payload);
    expect(first.queued).toBe(clips.length);
    expect(first.clips).toBe(clips.reduce((a, p) => a + p.count, 0));
    expect(first.credits).toBe(first.clips * 24);
    expect(clips.every((p) => p.product === 'BNK01' && p.count === 1 && typeof p.piece_type === 'string')).toBe(true);
    expect(clips.some((p) => p.piece_type === 'product_clip')).toBe(true);
    expect(g1.totals.pendingAi).toBe(first.clips); // اللي بالطريق ظاهر
    expect(g1.totals.toQueueAi).toBe(0);
    expect(g1.action).toBe('ok'); // اللي بالطريق ما بيقلب الحصة لـ«فوق المطلوب»
    const again = (await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 9999 } })).body;
    expect(again).toEqual({ queued: 0, clips: 0, credits: 0 }); // ما بيطلب مرتين
    const ev = (await pool.query("SELECT summary FROM events WHERE verb = 'bank.queue_flow'")).rows;
    expect(ev.length).toBe(1);
  });

  it('الضغطتين بنفس اللحظة: بينحطوا مرة وحدة بس (التانية busy أو صفر)', async () => {
    await pool.query('DELETE FROM job');
    await set('bank.flowBatch', 100);
    const post = () => j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK02', expectClips: 9999 } });
    const rs = await Promise.all([post(), post(), post()]);
    for (const r of rs) expect([200, 409]).toContain(r.status);
    for (const r of rs.filter((x) => x.status === 409)) expect(r.body.error).toBe('busy');
    const done = rs.filter((r) => r.status === 200);
    const g = (await j('GET', '/api/pieces/gap?product=BNK02')).body.products[0];
    expect(done.reduce((a, r) => a + r.body.clips, 0)).toBe(g.totals.pendingAi);
    expect(done.filter((r) => r.body.queued > 0).length).toBe(1);
  });

  it('التأكيد من الخادم: expectClips لازم، وإذا الحساب كبر عن اللي شافه أحمد ما بينفّذ (changed)، والمنتج لازم', async () => {
    await pool.query('DELETE FROM job');
    await pool.query('DELETE FROM piece');
    await set('bank.flowBatch', 8);
    expect((await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01' } })).body.error).toBe('expect_required');
    expect((await j('POST', '/api/pieces/queue-flow', { body: { expectClips: 5 } })).body.error).toBe('bad_product');
    const r = await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 1 } });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('changed');
    expect((await pool.query('SELECT count(*)::int AS n FROM job')).rows[0].n).toBe(0);
  });

  it('حدّ الطلب الواحد واللوحة الممتلئة: النتيجة بتقول partial وبينسجّل الأثر', async () => {
    await pool.query('DELETE FROM job');
    await pool.query('DELETE FROM piece');
    const lastEv = (await pool.query('SELECT COALESCE(max(id), 0) AS m FROM events')).rows[0].m;
    await set('bank.targetVideos', 5000);
    await set('bank.flowBatch', 1);
    const lim = (await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 999999 } })).body;
    expect(lim).toMatchObject({ queued: 20, partial: 'call_limit' });
    expect((await pool.query("SELECT summary FROM events WHERE verb = 'bank.queue_flow' AND id > $1", [lastEv])).rows[0].summary).toContain('call_limit');
    // لوحة ممتلئة
    await pool.query('DELETE FROM job');
    await pool.query("INSERT INTO job (type, role, put_by, status) SELECT 'download', 'hermes', 't', 'queued' FROM generate_series(1, 2000)");
    const full = (await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 999999 } })).body;
    expect(full).toMatchObject({ queued: 0, partial: 'board_full' });
    await pool.query('DELETE FROM job');
    await set('bank.targetVideos', 24);
    await set('bank.flowBatch', 1);
  });

  it('الشغلة الشغّالة اللي سجّلت بعض قطعها ما بتنعدّ مرتين (بالطريق + موجودة)', async () => {
    await pool.query('DELETE FROM job');
    await pool.query('DELETE FROM piece');
    await set('bank.targetVideos', 200);
    await set('bank.flowBatch', 50);
    const before = row((await j('GET', '/api/pieces/gap?product=BNK01')).body, 'BNK01', 'product_clip');
    const jid = (await pool.query("INSERT INTO job (type, role, put_by, status, payload, taken_by, heartbeat_at) VALUES ('flow_clip', 'claude', 't', 'running', $1, 'x', now()) RETURNING id", [JSON.stringify({ product: 'BNK01', piece_type: 'product_clip', count: 10 })])).rows[0].id;
    expect(row((await j('GET', '/api/pieces/gap?product=BNK01')).body, 'BNK01', 'product_clip').pendingAi).toBe(10);
    const pr = (await pool.query("SELECT id FROM product WHERE code = 'BNK01'")).rows[0].id;
    await pool.query("INSERT INTO piece (product_id, type, source, from_ms, to_ms, drive_url, job_id, made_by) SELECT $1, 'product_clip', 'ai', NULL, NULL, 'https://drive.google.com/file/d/dc' || g || '/view', $2, 'test' FROM generate_series(1, 4) g", [pr, jid]);
    const after = row((await j('GET', '/api/pieces/gap?product=BNK01')).body, 'BNK01', 'product_clip');
    expect(after.pendingAi).toBe(6); // 10 مطلوبة - 4 سجّلت
    expect(after.haveAi).toBe(4);
    expect(after.toQueueAi).toBe(Math.max(0, before.needAi - 4 - 6));
  });

  it('أسماء المنتجات والإعدادات ما بتظهر لمفتاح ما إله catalog:read وsettings:read؛ وحدّ العدّ حقيقي', async () => {
    const g = (await j('GET', '/api/pieces/gap', { token: reader })).body;
    expect(g.products[0].name).toBeUndefined();
    expect(g.settings).toBeUndefined();
    expect(g.truncated).toBe(false);
    const s = (await j('GET', '/api/pieces/gap')).body;
    expect(s.products[0].name).toBeTruthy();
    expect(s.settings.targetVideos).toBeGreaterThan(0);
  });

  it('بيانات الأنواع الغلط بترفض عند البناء (سقف ناقص أو إعداد مجهول)', async () => {
    const { createBank } = await import('../server/bank.mjs');
    const mk = (t) => () => createBank({ pool, settings: {}, jobs: { setGate() {} }, types: { video: { prefix: 'V', digits: 3, seriesLabel: 's' }, types: { x: { label: 'x', sources: ['real'], ...t } } } });
    expect(mk({ perVideo: 1 })).toThrow(/سقف/);
    expect(mk({ perVideo: 1, cap: 0 })).toThrow(/سقف/);
    expect(mk({ perVideo: 1, cap: 3, capSetting: 'bank.capCta' })).toThrow(/سقف/);
    expect(mk({ perVideo: 1, capSetting: 'bank.nope' })).toThrow(/سقف/);
    expect(mk({ perVideo: -1, cap: 1 })).toThrow(/perVideo/);
    expect(mk({ perVideo: 0 })).not.toThrow();
    expect(mk({ perVideo: 2, cap: 4 })).not.toThrow();
  });

  it('حصة الذكاء الاصطناعي فوق المطلوب: بيوقّف فلو وما بيحط شغل', async () => {
    await pool.query('DELETE FROM job');
    await pool.query('DELETE FROM piece');
    await set('bank.aiSharePct', 10);
    await seed('BNK01', 'cta', 'ai', 5, 'cta');
    await seed('BNK01', 'cta', 'real', 1, 'ctr');
    const g = (await j('GET', '/api/pieces/gap?product=BNK01')).body.products[0];
    expect(g.action).toBe('pause_flow');
    expect((await j('POST', '/api/pieces/queue-flow', { body: { product: 'BNK01', expectClips: 9999 } })).body).toEqual({ queued: 0, clips: 0, credits: 0 });
    expect((await pool.query("SELECT count(*)::int AS n FROM job")).rows[0].n).toBe(0);
  });

  it('إعدادات البنك: أحمد بس بيغيّرها وبمدى ضيّق', async () => {
    expect((await j('PUT', '/api/settings/bank.aiSharePct', { token: claude, body: { value: 5 } })).status).toBe(403);
    expect((await set('bank.aiSharePct', 101)).status).toBe(422);
    expect((await set('bank.targetVideos', 0)).status).toBe(422);
  });
  it('«تصويرنا» (own) بيتعدّ حقيقي بحسبة النقص، والقطعة غير النظيفة ما بتتعدّ', async () => {
    await pool.query("INSERT INTO product (code, name, kind) VALUES ('BNK03', 'منتج تالت', 'exact')");
    await seed('BNK03', 'ending', 'own', 2, 'own');
    await seed('BNK03', 'ending', 'real', 1, 'rl');
    await seed('BNK03', 'ending', 'real', 1, 'dirty');
    await pool.query("UPDATE piece SET clean = false WHERE source_ref LIKE 'dirty%'");
    await pool.query("UPDATE piece SET clean = true WHERE source_ref LIKE 'own%'");
    const g = (await j('GET', '/api/pieces/gap?product=BNK03')).body;
    expect(row(g, 'BNK03', 'ending')).toMatchObject({ haveReal: 3, haveAi: 0 }); // 2 تصويرنا + 1 حقيقي، والنظيفة=false برّا
    // النوع voiceover وready_video ما بينحسبوا بالنقص (عددهم بالفيديو صفر)
    expect(g.products[0].types.map((t) => t.type)).not.toContain('voiceover');
    expect(g.products[0].types.map((t) => t.type)).not.toContain('ready_video');
  });
});
