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
  const start = async (type, payload = {}) => {
    await jobs.put({ type, ref: 'R-1', payload }, 'test');
    return (await tool(hermes, 'take_work', { types: [type] })).v;
  };

  it('الترحيل 009 إضافة بس وتراجعه بيشيل جدول القطع بس وبيرجع ينبني', async () => {
    const { readFile } = await import('node:fs/promises');
    const { migrate } = await import('../server/db.mjs');
    await pool.query(await readFile(new URL('../server/migrations/down/009_piece.sql', import.meta.url), 'utf8'));
    expect((await pool.query("SELECT to_regclass('public.piece') AS p, to_regclass('public.job') AS j")).rows[0]).toEqual({ p: null, j: 'job' });
    expect(await migrate(pool)).toEqual(['009_piece.sql']);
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
    const j2 = await start('clips', { product: 'TRF01' });
    expect((await piece(hermes, { job_id: j2.id, type: 'product_clip', drive_url: 'https://drive.google.com/file/d/ai1/view' })).v).toMatchObject({ source: 'ai', type: 'product_clip' });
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
    expect((await piece(hermes, { ...ok, product: 'NOPE9' })).v).toBe('unknown_product');
    expect((await piece(hermes, { ...ok, source_ref: '0791234567' })).v).toBe('bad_source_ref');
    expect((await piece(hermes, { ...ok, job_id: 'not-a-uuid' })).v).toBe('not_found');
    expect((await piece(claude, ok)).v).toBe('not_yours'); // Claude مو آخذ الشغلة
    expect((await piece(hermes, ok)).v).toMatchObject({ id: expect.any(String) });
    expect((await piece(hermes, ok)).v).toBe('duplicate_piece'); // نفس الملف
    expect((await piece(hermes, { ...ok, drive_url: 'https://drive.google.com/file/d/other/view' })).v).toBe('duplicate_piece'); // نفس القص من نفس المصدر
    // شغلة مونتاج ما بتطلّع قطع
    const m = await start('montage');
    expect((await piece(hermes, { ...ok, job_id: m.id, drive_url: 'https://drive.google.com/file/d/m1/view' })).v).toBe('not_a_piece_job');
    // الذكاء الاصطناعي ما بيعمل فيديو خام
    const a = await start('clips', { product: 'TRF01' });
    expect((await piece(hermes, { job_id: a.id, type: 'raw_related', drive_url: 'https://drive.google.com/file/d/rawai/view' })).v).toBe('source_not_allowed');
    // شغلة انتهت: ما بتقبل قطع
    await tool(hermes, 'finish_work', { id: c.id, drive_url: DRIVE, result: 'ok' });
    expect((await piece(hermes, { ...ok, drive_url: 'https://drive.google.com/file/d/late/view', from_ms: 5000, to_ms: 6000 })).v).toBe('not_yours');
  });

  it('الصلاحيات: مفتاح هيرمز بيضيف بس ما بيقرا القائمة ولا بيسحب قطعة؛ Claude بيقرا؛ الجلسة بتسحب؛ ميوز ما بيلمس', async () => {
    await pool.query('DELETE FROM piece');
    await pool.query('DELETE FROM job');
    await putProduct('TRF01');
    const c = await start('cut', { product: 'TRF01' });
    const made = (await piece(hermes, { job_id: c.id, type: 'cta', drive_url: DRIVE })).v;
    expect((await j('GET', '/api/pieces', { token: hermes })).status).toBe(403);
    expect((await tool(hermes, 'list_pieces')).rpcError).toBeTruthy(); // الأداة مش ظاهرة لهيرمز
    expect((await tool(claude, 'list_pieces')).v.length).toBe(1);
    expect((await tool(claude, 'add_piece', { job_id: c.id, type: 'cta', drive_url: 'https://drive.google.com/file/d/c2/view' })).v).toBe('not_yours'); // شغلة هيرمز: Claude ما بيضيف عليها
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { token: claude, body: {} })).status).toBe(403);
    expect((await j('GET', '/api/pieces', { token: muse })).status).toBe(403);
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { body: {} })).status).toBe(200);
    expect((await j('POST', `/api/pieces/${made.id}/retire`, { body: {} })).status).toBe(404); // مسحوبة أصلاً
    expect((await j('GET', '/api/pieces/summary')).body.summary).toEqual([]); // المسحوبة ما بتنعدّ
    expect((await j('GET', '/api/pieces?state=retired')).body.pieces.length).toBe(1);
    expect((await j('GET', '/api/pieces?type=__proto__')).status).toBe(422);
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
