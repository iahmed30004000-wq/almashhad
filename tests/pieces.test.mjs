// لوحة الشغل (هيرمز وClaude) على قاعدة حقيقية: أخذ بلا تكرار، نبضة، فشل، علوق، مفتاح هيرمز ضيّق، المفتاح الملغى، وميوز ما تغيّر.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const DRIVE = 'https://drive.google.com/file/d/abc123/view';

describe.skipIf(!DB)('بنك القطع', () => {
  let pool, server, base, cookie, pieces, jobs, alerts, notifyFails, hermes, claude, muse;
  const j = async (method, path, { body, token, headers = {} } = {}) => {
    const r = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const rpc = async (token, method, params, id = 1) => {
    const r = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const tool = async (token, name, args = {}) => {
    const r = await rpc(token, 'tools/call', { name, arguments: args });
    if (r.body?.error) return { rpcError: r.body.error };
    const t = r.body.result.content[0].text;
    let v = t;
    try {
      v = JSON.parse(t);
    } catch {
      /* نص عادي */
    }
    return { isError: Boolean(r.body.result.isError), v };
  };
  const mintKey = async (role) => {
    const r = await j('POST', '/api/jobs/keys', { body: { role } });
    if (r.body?.token) expect(r.status).toBe(201);
    return r.body?.token;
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
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const types = JSON.parse(await readFile(new URL('../server/jobtypes.json', import.meta.url), 'utf8'));
    alerts = [];
    notifyFails = false;
    const notify = {
      send: async (line) => {
        if (notifyFails) throw new Error('boom');
        alerts.push(line);
        return { sent: true };
      },
    };
    jobs = createJobs({ pool, settings, types, notify });
    const { createPieces } = await import('../server/pieces.mjs');
    pieces = createPieces({ pool, jobs, types: JSON.parse(await readFile(new URL('../server/piecetypes.json', import.meta.url), 'utf8')) });
    const mcp = createMcp({ jobs, pieces, roles: types.roles });
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), jobs, mcp, pieces });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    hermes = await mintKey('hermes');
    claude = await mintKey('claude');
    muse = (await j('POST', '/api/tokens', { body: { name: 'muse', scopes: ['links:read', 'links:write', 'catalog:read'] } })).body.token;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  const piece = (token, args) => tool(token, 'add_piece', args);
  const putProduct = async (code) => (await pool.query("INSERT INTO product (code, name, kind) VALUES ($1, $1, 'exact') ON CONFLICT DO NOTHING", [code]));
  const start = async (type, payload = {}, who = hermes) => {
    await jobs.put({ type, ref: 'R-1', payload }, 'test');
    return (await tool(who, 'take_work', { types: [type] })).v;
  };

  it('الترحيل 009 إضافة بس وتراجعه بيشيل جدول القطع بس وبيرجع ينبني', async () => {
    const { readFile } = await import('node:fs/promises');
    const { migrate } = await import('../server/db.mjs');
    const guard = await pool.connect();
    await expect(guard.query(await readFile(new URL('../server/migrations/down/009_piece.sql', import.meta.url), 'utf8'))).rejects.toThrow(/011/); // 009 بتحمي: لازم تراجع 011 أول
    await guard.query('ROLLBACK');
    guard.release();
    const g2 = await pool.connect();
    await expect(g2.query(await readFile(new URL('../server/migrations/down/011_combo.sql', import.meta.url), 'utf8'))).rejects.toThrow(/012/); // 011 بتحمي: لازم تراجع 012 أول
    await g2.query('ROLLBACK');
    g2.release();
    await pool.query(await readFile(new URL('../server/migrations/down/012_gates.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/011_combo.sql', import.meta.url), 'utf8'));
    const g3 = await pool.connect();
    await expect(g3.query(await readFile(new URL('../server/migrations/down/009_piece.sql', import.meta.url), 'utf8'))).rejects.toThrow(/013/); // 009 بتحمي: لازم تراجع 013 أول
    await g3.query('ROLLBACK');
    g3.release();
    await pool.query(await readFile(new URL('../server/migrations/down/013_piece_model.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/009_piece.sql', import.meta.url), 'utf8'));
    expect((await pool.query("SELECT to_regclass('public.piece') AS p, to_regclass('public.job') AS j")).rows[0]).toEqual({ p: null, j: 'job' });
    expect(await migrate(pool)).toEqual(['009_piece.sql', '010_piece_name.sql', '011_combo.sql', '012_gates.sql', '013_piece_model.sql']);
    expect((await pool.query("SELECT to_regclass('public.piece') AS p")).rows[0].p).toBe('piece');
  });

  it('قطعة حقيقية من شغلة قص: المصدر من نوع الشغلة، المنتج من الشغلة، والعدّ بالملخّص', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const j1 = await start('cut', { product: 'TRF01', source: 'CR104' });
    const r = await piece(hermes, { job_id: j1.id, type: 'hook_related', from_ms: 0, to_ms: 3000, drive_url: DRIVE });
    expect(r.v).toMatchObject({ product: 'TRF01', type: 'hook_related', source: 'real', sourceRef: 'CR104', fromMs: 0, toMs: 3000, uses: 0 });
    expect((await piece(hermes, { job_id: j1.id, type: 'raw_related', drive_url: 'https://drive.google.com/file/d/raw1/view' })).v).toMatchObject({ source: 'real', fromMs: null });
    const sum = (await j('GET', '/api/pieces/summary')).body;
    expect(sum.summary).toEqual(expect.arrayContaining([{ product: 'TRF01', type: 'hook_related', source: 'real', n: 1 }]));
    expect(sum.types.hook_related.label).toBeTruthy();
    // لقطات الذكاء الاصطناعي: المصدر ai
    const j2 = await start('flow_clip', { product: 'TRF01' }, claude);
    expect((await piece(claude, { job_id: j2.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/ai1/view' })).v).toMatchObject({ source: 'ai', type: 'product_clip' });
    expect((await j('GET', '/api/pieces?source=ai', { token: claude })).body.pieces.length).toBe(1);
  });

  it('رفض: نوع مجهول، فيديو خام بمصدر ai، مدى غلط، رابط مو درايف، منتج مجهول، شغلة مو للقطع، مو صاحبها، تكرار', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { product: 'TRF01', source: 'CR105' });
    const ok = { job_id: c.id, type: 'ending', drive_url: DRIVE, from_ms: 1000, to_ms: 2000 };
    for (const type of ['constructor', '__proto__', 'nope']) expect((await piece(hermes, { ...ok, type })).v, type).toBe('bad_piece_type');
    expect((await piece(hermes, { ...ok, from_ms: 2000, to_ms: 1000 })).v).toBe('bad_range');
    expect((await piece(hermes, { ...ok, to_ms: undefined })).v).toBe('bad_range');
    expect((await piece(hermes, { ...ok, drive_url: 'https://evil.example/x' })).v).toBe('bad_drive_url');
    expect((await piece(hermes, { ...ok, drive_url: undefined })).v).toBe('drive_url_required');
    expect((await piece(hermes, { ...ok, product: 'NOPE9' })).v).toBe('product_mismatch'); // الشغلة إلها منتج: غيره مرفوض
    const free = await start('cut', { source: 'CR110' });
    expect((await piece(hermes, { ...ok, job_id: free.id, product: 'NOPE9' })).v).toBe('unknown_product');
    expect((await piece(hermes, { ...ok, source_ref: '0791234567' })).v).toBe('bad_source_ref');
    expect((await piece(hermes, { ...ok, job_id: 'not-a-uuid' })).v).toBe('not_found');
    expect((await piece(claude, ok)).v).toBe('not_yours'); // Claude مو آخذ الشغلة
    expect((await piece(hermes, ok)).v).toMatchObject({ id: expect.any(String) });
    expect((await piece(hermes, ok)).v).toMatch(/^duplicate_piece:P\d+$/); // نفس الملف: بيسمّي الأولى
    expect((await piece(hermes, { ...ok, drive_url: 'https://drive.google.com/file/d/other/view' })).v).toBe('duplicate_piece'); // نفس القص من نفس المصدر
    // شغلة مونتاج (Claude) ما بتطلّع قطع
    const m = await start('montage', {}, claude);
    expect((await piece(claude, { ...ok, job_id: m.id, drive_url: 'https://drive.google.com/file/d/m1/view' })).v).toBe('not_a_piece_job');
    // الذكاء الاصطناعي ما بيعمل فيديو خام
    const a = await start('flow_clip', { product: 'TRF01' }, claude);
    expect((await piece(claude, { job_id: a.id, type: 'raw_related', drive_url: 'https://drive.google.com/file/d/rawai/view' })).v).toBe('source_not_allowed');
    // شغلة انتهت: ما بتقبل قطع
    await tool(hermes, 'finish_work', { id: c.id, drive_url: DRIVE, result: 'ok' });
    expect((await piece(hermes, { ...ok, drive_url: 'https://drive.google.com/file/d/late/view', from_ms: 5000, to_ms: 6000 })).v).toBe('not_yours');
  });

  it('الصلاحيات: مفتاح هيرمز بيضيف بس ما بيقرا القائمة ولا بيسحب قطعة؛ Claude بيقرا؛ الجلسة بتسحب؛ ميوز ما بيلمس', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { product: 'TRF01', source: 'CR106' });
    const made = (await piece(hermes, { job_id: c.id, type: 'cta', from_ms: 0, to_ms: 2000, drive_url: DRIVE })).v;
    expect((await j('GET', '/api/pieces', { token: hermes })).status).toBe(403);
    expect((await tool(hermes, 'list_pieces')).rpcError).toBeTruthy(); // الأداة مش ظاهرة لهيرمز
    expect((await tool(claude, 'list_pieces')).v.length).toBe(1);
    expect((await tool(claude, 'add_piece', { job_id: c.id, type: 'cta', drive_url: 'https://drive.google.com/file/d/c2/view' })).v).toBe('not_yours'); // شغلة هيرمز: Claude ما بيضيف عليها
    // مفتاح بصلاحية القراءة بس (pieces:read) بيقرا ولا بيكتب
    const reader = (await j('POST', '/api/tokens', { body: { name: 'reader', scopes: ['pieces:read'] } })).body.token;
    expect((await j('GET', '/api/pieces', { token: reader })).status).toBe(200);
    expect((await j('GET', '/api/pieces/summary', { token: reader })).status).toBe(200);
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { token: reader, body: {} })).status).toBe(403);
    expect((await tool(reader, 'list_pieces')).v.length).toBe(1);
    expect((await rpc(reader, 'tools/list', {})).body.result.tools.map((t) => t.name)).toEqual(['list_pieces']);
    expect((await rpc(hermes, 'tools/list', {})).body.result.tools.map((t) => t.name)).toContain('add_piece');
    expect((await rpc(hermes, 'tools/list', {})).body.result.tools.map((t) => t.name)).not.toContain('list_pieces');
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { token: claude, body: {} })).status).toBe(403);
    expect((await j('GET', '/api/pieces', { token: muse })).status).toBe(403);
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { body: {} })).status).toBe(200);
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { body: {} })).status).toBe(404); // مسحوبة أصلاً
    expect((await j('GET', '/api/pieces/summary')).body.summary).toEqual([]); // المسحوبة ما بتنعدّ
    expect((await j('GET', '/api/pieces?state=retired')).body.pieces.length).toBe(1);
    expect((await j('GET', '/api/pieces?type=__proto__')).status).toBe(422);
  });

  it('رفض إضافي: منتج غير منتج الشغلة، قص بلا مدى أو مصدر، مصدر تالف بالشغلة، مدة غلط، وحدّ القطع للشغلة', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    await putProduct('TRF02');
    const c = await start('cut', { product: 'TRF01', source: 'CR107' });
    const ok = { job_id: c.id, type: 'ending', drive_url: DRIVE, from_ms: 1000, to_ms: 2000 };
    expect((await piece(hermes, { ...ok, product: 'TRF02' })).v).toBe('product_mismatch');
    expect((await piece(hermes, { ...ok, product: 'trf01' })).v).toMatchObject({ product: 'TRF01' }); // نفس المنتج بحروف مختلفة مقبول، والرمز الأصلي بيرجع
    const noRange = { job_id: c.id, type: 'ending', drive_url: 'https://drive.google.com/file/d/nr/view' };
    expect((await piece(hermes, noRange)).v).toBe('cut_needs_range_and_source');
    for (const bad of [{ from_ms: -1, to_ms: 5 }, { from_ms: 1.5, to_ms: 5 }, { from_ms: '1', to_ms: 5 }, { from_ms: 0, to_ms: 99999999999 }]) expect((await piece(hermes, { ...noRange, ...bad })).v, JSON.stringify(bad)).toMatch(/^bad_(from|to)_ms$/);
    expect((await piece(hermes, { ...noRange, from_ms: 0, to_ms: 5, duration_ms: -3 })).v).toBe('bad_duration_ms');
    // شغلة مصدرها تالف بيرفض بدل ما يسكت
    const w = await start('cut', { product: 'TRF01', source: 'has space' });
    expect((await piece(hermes, { ...ok, job_id: w.id, drive_url: 'https://drive.google.com/file/d/w1/view' })).v).toBe('bad_source_ref');
    // نفس الرابط مع ?usp=sharing = نفس القطعة
    expect((await piece(hermes, { ...ok, from_ms: 5000, to_ms: 6000, drive_url: `${DRIVE}?usp=sharing` })).v).toMatch(/^duplicate_piece/);
    // فيديو خام بلا مدى مقبول (مش قص)
    expect((await piece(hermes, { job_id: c.id, type: 'raw_related', drive_url: 'https://drive.google.com/file/d/rw9/view', duration_ms: 90000 })).v).toMatchObject({ durationMs: 90000 });
  });

  it('حدّ القطع للشغلة الوحدة، والسحب بيحرّر القفل، وتكرار متزامن بيعدّي وحدة بس', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { product: 'TRF01', source: 'CR108' });
    const a = { job_id: c.id, type: 'hook_related', from_ms: 0, to_ms: 1000, drive_url: 'https://drive.google.com/file/d/par1/view' };
    const rs = await Promise.all([piece(hermes, a), piece(hermes, a), piece(hermes, a)]);
    expect(rs.filter((r) => r.v?.id).length).toBe(1);
    expect(rs.filter((r) => String(r.v).startsWith('duplicate_piece')).length).toBe(2);
    // السحب بيحرّر القفل: نفس الملف بيرجع يتسجّل
    const first = rs.find((r) => r.v?.id).v;
    expect((await j('POST', `/api/pieces/${first.id}/retire`, { body: {} })).status).toBe(200);
    expect((await piece(hermes, a)).v).toMatchObject({ id: expect.any(String) });
    // الحدّ
    await pool.query("INSERT INTO piece (product_id, type, source, source_ref, from_ms, to_ms, drive_url, job_id, made_by) SELECT NULL, 'cta', 'real', 'X' || g, g, g + 1, 'https://drive.google.com/file/d/bulk' || g || '/view', $1, 'test' FROM generate_series(1, 199) g", [c.id]);
    expect((await piece(hermes, { ...a, type: 'cta', from_ms: 900, to_ms: 901, drive_url: 'https://drive.google.com/file/d/over/view' })).v).toBe('too_many_pieces');
  });

  it('القائمة: فلتر «عام» والمنتج والنوع، وClaude بلا أداة add_piece على شغلة مو إلو، وبدون خدمة القطع ما في أدوات قطع', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { source: 'CR109' }); // بلا منتج = «عام»
    expect((await piece(hermes, { job_id: c.id, type: 'cta', from_ms: 0, to_ms: 900, drive_url: DRIVE })).v).toMatchObject({ product: null });
    expect((await piece(hermes, { job_id: c.id, type: 'cta', from_ms: 0, to_ms: 900, drive_url: 'https://drive.google.com/file/d/g2/view', product: 'NOPE9' })).v).toBe('unknown_product');
    expect((await j('GET', '/api/pieces?product=_general')).body.pieces.length).toBe(1);
    expect((await j('GET', '/api/pieces?product=TRF01')).body.pieces.length).toBe(0);
    expect((await j('GET', '/api/pieces?type=cta&source=real')).body.pieces.length).toBe(1);
    expect((await j('GET', '/api/pieces?source=ai')).body.pieces.length).toBe(0);
    expect((await j('GET', '/api/pieces?source=constructor')).status).toBe(422);
    const { createMcp } = await import('../server/mcp.mjs');
    const jt = JSON.parse(await readFile(new URL('../server/jobtypes.json', import.meta.url), 'utf8'));
    const bare = createMcp({ jobs, roles: jt.roles });
    const principal = { kind: 'token', scopes: ['jobs:hermes'], name: 'hermes', id: 'x' };
    const listed = await bare.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, principal);
    expect(listed.body.result.tools.map((t) => t.name)).not.toContain('add_piece');
    expect(listed.body.result.tools.map((t) => t.name)).not.toContain('list_pieces');
  });

  it('لقطات فلو شغل Claude مباشرة (هيرمز ما بيشوفها)، وشغلة قص عالقة بياخدها Claude بالبديل وبيضيف قطع حقيقية عليها', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    await jobs.put({ type: 'flow_clip', ref: 'R-8', payload: { product: 'TRF01' } }, 'test');
    expect((await tool(hermes, 'take_work', { types: ['flow_clip'] })).v).toBe('no_work');
    const f = (await tool(claude, 'take_work', { types: ['flow_clip'] })).v;
    expect(f).toMatchObject({ type: 'flow_clip', viaFallback: false });
    expect((await piece(hermes, { job_id: f.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/cl0/view' })).v).toBe('not_yours');
    expect((await piece(claude, { job_id: f.id, type: 'product_clip', duration_ms: 8000, drive_url: 'https://drive.google.com/file/d/cl1/view' })).v).toMatchObject({ source: 'ai', durationMs: 8000 });
    // قص عالق
    const c = (await jobs.put({ type: 'cut', ref: 'R-9', payload: { product: 'TRF01', source: 'CR111' } }, 'test')).id;
    expect((await tool(hermes, 'take_work', { types: ['cut'] })).v.id).toBe(c);
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '21 minutes' WHERE id = $1", [c]);
    await jobs.sweep();
    expect((await tool(claude, 'take_work', { types: ['cut'] })).v).toMatchObject({ id: c, viaFallback: true });
    expect((await piece(hermes, { job_id: c, type: 'cta', from_ms: 0, to_ms: 900, drive_url: 'https://drive.google.com/file/d/cut1/view' })).v).toBe('not_yours');
    expect((await piece(claude, { job_id: c, type: 'cta', from_ms: 0, to_ms: 900, drive_url: 'https://drive.google.com/file/d/cut2/view' })).v).toMatchObject({ source: 'real', type: 'cta' });
  });

  it('تصنيف وتسمية: شغلة classify_name بتشوف القطع بلا اسم لمنتجها بس، وبتسمّي وبتصحّح النوع', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    await putProduct('TRF02');
    const c = await start('cut', { product: 'TRF01', source: 'CR120' });
    const a = (await piece(hermes, { job_id: c.id, type: 'hook_related', from_ms: 0, to_ms: 3000, drive_url: 'https://drive.google.com/file/d/n1/view', name: '  هوك   السؤال  ' })).v;
    expect(a.name).toBe('هوك السؤال'); // مسافات منضّفة
    const b = (await piece(hermes, { job_id: c.id, type: 'ending', from_ms: 5000, to_ms: 6000, drive_url: 'https://drive.google.com/file/d/n2/view' })).v;
    expect(b.name).toBeNull();
    const c2 = await start('cut', { product: 'TRF02', source: 'CR121' });
    const other = (await piece(hermes, { job_id: c2.id, type: 'cta', from_ms: 0, to_ms: 900, drive_url: 'https://drive.google.com/file/d/n3/view' })).v;
    // شغلة التصنيف
    await jobs.put({ type: 'classify_name', ref: 'CL-1', payload: { product: 'TRF01' } }, 'test');
    const k = (await tool(hermes, 'take_work', { types: ['classify_name'] })).v;
    const list = (await tool(hermes, 'pieces_to_classify', { job_id: k.id })).v;
    expect(list.map((x) => x.id)).toEqual([b.id]); // اللي بلا اسم ولنفس المنتج بس
    const cls = (id, args) => tool(hermes, 'classify_piece', { job_id: k.id, piece_id: id, ...args });
    expect((await cls(b.id, { name: 'نهاية بشكر', type: 'cta' })).v).toMatchObject({ id: b.id, name: 'نهاية بشكر', type: 'cta' });
    expect((await cls(b.id, {})).v).toBe('nothing_to_change');
    expect((await cls(b.id, { name: 'x'.repeat(121) })).v).toBe('bad_name');
    expect((await cls(b.id, { name: 'اتصل 0791234567' })).v).toBe('customer_data');
    expect((await cls(b.id, { type: 'nope' })).v).toBe('bad_piece_type');
    expect((await cls(other.id, { name: 'مش إلي' })).v).toBe('product_mismatch'); // قطعة منتج ثاني
    expect((await cls('not-a-uuid', { name: 'x' })).v).toBe('not_found');
    // الصلاحيات: مو شغلة تصنيف، أو مو آخذها
    expect((await tool(hermes, 'classify_piece', { job_id: c.id, piece_id: b.id, name: 'x' })).v).toBe('not_a_classify_job');
    expect((await tool(claude, 'classify_piece', { job_id: k.id, piece_id: b.id, name: 'x' })).v).toBe('not_yours');
    expect((await tool(claude, 'pieces_to_classify', { job_id: k.id })).v).toBe('not_yours');
    // raw_related بيسمح بالمصدر real بس: تحويل قطعة ذكاء اصطناعي له مرفوض
    const f = await start('flow_clip', { product: 'TRF01' }, claude);
    const ai = (await piece(claude, { job_id: f.id, type: 'product_clip', duration_ms: 8000, drive_url: 'https://drive.google.com/file/d/n4/view' })).v;
    expect((await cls(ai.id, { type: 'raw_related' })).v).toBe('source_not_allowed');
    // بعد الإنهاء ما بتقبل
    await tool(hermes, 'finish_work', { id: k.id, result: 'خلص' });
    expect((await cls(b.id, { name: 'متأخر' })).v).toBe('not_yours');
    // الاسم بيظهر بالقائمة وبالأحداث بلا اسم القطعة
    expect((await j('GET', '/api/pieces?product=TRF01', { token: claude })).body.pieces.find((x) => x.id === b.id).name).toBe('نهاية بشكر');
    const ev = (await pool.query("SELECT summary FROM events WHERE verb = 'piece.classify'")).rows;
    expect(ev.length).toBe(1);
    expect(ev[0].summary).not.toContain('بشكر');
  });

  it('تصنيف: قطعة مسمّاة ما بتنكتب فوقها، تحويل خام لقص بلا مدى مرفوض، تصادم النوع، قطعة مسحوبة، وشغلة بلا منتج بتلمس «عام» بس', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { product: 'TRF01', source: 'CR130' });
    const raw = (await piece(hermes, { job_id: c.id, type: 'raw_related', drive_url: 'https://drive.google.com/file/d/rw1/view', name: 'فيديو كامل' })).v;
    const h1 = (await piece(hermes, { job_id: c.id, type: 'hook_related', from_ms: 0, to_ms: 1000, drive_url: 'https://drive.google.com/file/d/h1/view' })).v;
    const h2 = (await piece(hermes, { job_id: c.id, type: 'ending', from_ms: 0, to_ms: 1000, drive_url: 'https://drive.google.com/file/d/h2/view' })).v;
    expect((await piece(hermes, { job_id: c.id, type: 'cta', from_ms: 2000, to_ms: 3000, drive_url: 'https://drive.google.com/file/d/h3/view', name: 'x'.repeat(121) })).v).toBe('bad_name');
    expect((await piece(hermes, { job_id: c.id, type: 'cta', from_ms: 2000, to_ms: 3000, drive_url: 'https://drive.google.com/file/d/h3/view', name: 'رقمي 0791234567' })).v).toBe('customer_data');
    await jobs.put({ type: 'classify_name', ref: 'CL-2', payload: { product: 'TRF01' } }, 'test');
    const k = (await tool(hermes, 'take_work', { types: ['classify_name'] })).v;
    const cls = (id, args) => tool(hermes, 'classify_piece', { job_id: k.id, piece_id: id, ...args });
    expect((await cls(raw.id, { name: 'اسم جديد' })).v).toBe('already_named');
    expect((await cls(raw.id, { type: 'cta' })).v).toBe('cut_needs_range_and_source'); // الخام بلا مدى ما بيصير قص
    expect((await cls(h1.id, { name: 'هوك' })).v).toMatchObject({ name: 'هوك' });
    expect((await cls(h1.id, { type: 'ending' })).v).toBe('duplicate_piece'); // ending بنفس القص موجودة (h2)
    // مسحوبة
    expect((await j('POST', `/api/pieces/${h2.id}/retire`, { body: {} })).status).toBe(200);
    expect((await cls(h2.id, { name: 'مسحوبة' })).v).toBe('not_found');
    // شغلة تصنيف بلا منتج: «عام» بس
    await jobs.put({ type: 'classify_name', ref: 'CL-3' }, 'test');
    const g = (await tool(hermes, 'take_work', { types: ['classify_name'] })).v;
    expect((await tool(hermes, 'classify_piece', { job_id: g.id, piece_id: h1.id, type: 'hook_unrelated' })).v).toBe('product_mismatch'); // قطعة منتج، والشغلة عامة
    expect((await tool(hermes, 'pieces_to_classify', { job_id: g.id })).v).toEqual([]);
  });

  it('الترحيل 010: إضافة عمود بس، تراجعه بيشيل العمود، وتراجع 009 بيشيله هو كمان', async () => {
    const { readFile } = await import('node:fs/promises');
    const { migrate } = await import('../server/db.mjs');
    await pool.query(await readFile(new URL('../server/migrations/down/010_piece_name.sql', import.meta.url), 'utf8'));
    expect((await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'piece' AND column_name = 'name'")).rows[0].n).toBe(0);
    expect(await migrate(pool)).toEqual(['010_piece_name.sql']);
    expect((await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name = 'piece' AND column_name = 'name'")).rows[0].n).toBe(1);
    await expect(pool.query("INSERT INTO piece (type, source, drive_url, made_by, name) VALUES ('cta', 'real', 'https://x.example/a', 't', '')")).rejects.toThrow();
  });

  it('الترحيل 013 إضافة أعمدة بس: تراجعه بيشيل أرقام القطع والحقول الجديدة وبيرجع ينبني', async () => {
    const { readFile } = await import('node:fs/promises');
    const { migrate } = await import('../server/db.mjs');
    const cols = async () => (await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'piece' AND column_name IN ('seq', 'description', 'spoken_text', 'shot_desc', 'clean', 'drive_file_id', 'fingerprint')")).rows.length;
    expect(await cols()).toBe(7);
    await pool.query(await readFile(new URL('../server/migrations/down/013_piece_model.sql', import.meta.url), 'utf8'));
    expect(await cols()).toBe(0);
    expect(await migrate(pool)).toEqual(['013_piece_model.sql']);
    expect(await cols()).toBe(7);
  });

  it('رقم القطعة P: كاتبين بنفس اللحظة بياخدوا أرقام مختلفة، والرقم المسحوب ما بينعطى مرة تانية', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const job = await start('own_upload', { product: 'TRF01' });
    const urls = Array.from({ length: 12 }, (_, i) => `https://drive.google.com/file/d/seqfile${String(i).padStart(12, '0')}/view`);
    const rs = await Promise.all(urls.map((u) => piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: u })));
    expect(rs.every((r) => r.v?.code)).toBe(true);
    const seqs = rs.map((r) => r.v.seq);
    expect(new Set(seqs).size).toBe(12);
    expect(rs.every((r) => r.v.code === `P${r.v.seq}`)).toBe(true);
    expect(rs[0].v.source).toBe('own');
    const top = Math.max(...seqs);
    // سحب أعلى قطعة: رقمها ما بيرجع ينعطى للجديدة
    await j('POST', `/api/pieces/${rs[seqs.indexOf(top)].v.id}/retire`, { body: {} });
    const next = (await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/seqfile_next_0001/view' })).v;
    expect(next.seq).toBeGreaterThan(top);
  });

  it('حقول القطعة الجديدة: وصف ونص مسموع ووصف لقطة بينحفظوا منضّفين، والمشبوه بينرفض', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const job = await start('own_upload', { product: 'TRF01' });
    const f = (n) => `https://drive.google.com/file/d/fields${String(n).padStart(14, '0')}/view`;
    const ok = (await piece(hermes, { job_id: job.id, type: 'voiceover', drive_url: f(1), description: '  تعليق عن المنتج  ', spoken_text: 'سطر أول\n\n\n\nسطر تاني', shot_desc: 'لقطة قريبة لليد', clean: true })).v;
    expect(ok).toMatchObject({ type: 'voiceover', source: 'own', description: 'تعليق عن المنتج', spokenText: 'سطر أول\n\nسطر تاني', shotDesc: 'لقطة قريبة لليد', clean: true });
    expect((await piece(hermes, { job_id: job.id, type: 'ready_video', drive_url: f(2) })).v).toMatchObject({ type: 'ready_video', clean: null, description: null });
    let badN = 0;
    const bad = async (a) => (await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: f(100 + (badN += 1)), ...a })).v;
    expect(await bad({ description: 'اتصل 0791234567 هلأ' })).toBe('customer_data');
    expect(await bad({ spoken_text: 'x'.repeat(8001) })).toBe('bad_spoken_text');
    expect(await bad({ shot_desc: 5 })).toBe('bad_shot_desc');
    expect(await bad({ description: '   ' })).toBe('bad_description');
    expect(await bad({ clean: 'yes' })).toBe('bad_clean');
    expect(await bad({ fingerprint: 'not hex!' })).toBe('bad_fingerprint');
    expect((await pool.query('SELECT count(*)::int AS n FROM piece')).rows[0].n).toBe(2);
  });

  it('نفس الملف ونفس بصمة الصورة عند نفس المنتج بينرفضوا وبيسمّوا الأولى؛ منتج تاني مسموح؛ متزامن بيعدّي وحدة', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    await putProduct('TRF02');
    const job = await start('own_upload', { product: 'TRF01' });
    const id = 'sameFileId1234567890';
    const first = (await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: `https://drive.google.com/file/d/${id}/view`, fingerprint: 'ABCDEF0123456789' })).v;
    // نفس الملف برابط وبمضيف تاني، وباسم مختلف: نفس المعرّف
    expect((await piece(hermes, { job_id: job.id, type: 'explain_scene', drive_url: `https://docs.google.com/file/d/${id}/edit?usp=sharing` })).v).toBe(`duplicate_piece:P${first.seq}`);
    // ملف تاني بنفس البصمة (الأحرف الكبيرة والصغيرة سوا)
    expect((await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/otherFile123456789012/view', fingerprint: 'abcdef0123456789' })).v).toBe(`duplicate_piece:P${first.seq}`);
    // منتج تاني بنفس البصمة: مسموح
    const job2 = await start('own_upload', { product: 'TRF02' });
    expect((await piece(hermes, { job_id: job2.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/thirdFile123456789012/view', fingerprint: 'abcdef0123456789' })).v).toMatchObject({ product: 'TRF02' });
    // القطعة المسحوبة بتحرّر مكانها
    await j('POST', `/api/pieces/${first.id}/retire`, { body: {} });
    expect((await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: `https://drive.google.com/file/d/${id}/view`, fingerprint: 'abcdef0123456789' })).v).toMatchObject({ product: 'TRF01' });
    // كاتبين بنفس اللحظة لنفس الملف: وحدة بس
    const rs = await Promise.all(Array.from({ length: 6 }, () => piece(hermes, { job_id: job.id, type: 'hook_related', drive_url: 'https://drive.google.com/file/d/raceFile1234567890123/view' , fingerprint: '1111222233334444' })));
    expect(rs.filter((r) => r.v?.id).length).toBe(1);
    expect(rs.filter((r) => String(r.v).startsWith('duplicate_piece')).length).toBe(5);
  });

  it('classify_piece: وصف ونص ووصف لقطة و«نظيفة؟» بتنكتب مرة وحدة، وما بنكتب فوقها', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const job = await start('own_upload', { product: 'TRF01' });
    const p = (await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/classifyOne12345678/view', description: 'وصف أول' })).v;
    await jobs.put({ type: 'classify_name', ref: 'C-1', payload: { product: 'TRF01' } }, 'test');
    const k = (await tool(hermes, 'take_work', { types: ['classify_name'] })).v;
    const cls = (args) => tool(hermes, 'classify_piece', { job_id: k.id, piece_id: p.id, ...args });
    expect((await cls({})).v).toBe('nothing_to_change');
    expect((await cls({ description: 'وصف تاني' })).v).toBe('already_set');
    expect((await cls({ spoken_text: 'الكلام', shot_desc: 'اللقطة', clean: false })).v).toMatchObject({ spokenText: 'الكلام', shotDesc: 'اللقطة', clean: false, description: 'وصف أول' });
    expect((await cls({ clean: true })).v).toBe('already_set');
    expect((await cls({ spoken_text: 'اتصل 0791234567' })).v).toBe('customer_data');
    // «مش نضيفة» بتلغي الخطط المخطّطة اللي فيها القطعة (متل السحب)
    const cb = (await pool.query("INSERT INTO combo (product_id, recipe_key, rank, batch, score, made_by) VALUES ((SELECT id FROM product WHERE code = 'TRF01'), repeat('a', 64), 1, 1, 50, 't') RETURNING id")).rows[0].id;
    const p2 = (await piece(hermes, { job_id: job.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/classifyTwo12345678/view' })).v;
    await pool.query('INSERT INTO combo_piece (combo_id, pos, piece_id) VALUES ($1, 1, $2)', [cb, p2.id]);
    expect((await tool(hermes, 'classify_piece', { job_id: k.id, piece_id: p2.id, clean: false })).v).toMatchObject({ clean: false });
    expect((await pool.query('SELECT state FROM combo WHERE id = $1', [cb])).rows[0].state).toBe('canceled');
  });

  it('الأحداث: كل قطعة بتنسجّل باسم المفتاح، بلا رابط الدرايف', async () => {
    const ev = (await pool.query("SELECT actor, summary FROM events WHERE verb = 'piece.add' ORDER BY id")).rows;
    expect(ev.length).toBeGreaterThan(0);
    for (const e of ev) {
      expect(e.actor).toMatch(/^token:/);
      expect(e.summary).not.toContain('drive.google.com');
    }
  });
});
