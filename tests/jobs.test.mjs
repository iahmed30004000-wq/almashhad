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

describe.skipIf(!DB)('لوحة الشغل', () => {
  let pool, server, base, cookie, jobs, alerts, notifyFails, hermes, claude, muse, bareJobs;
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
  const reset = () => pool.query('DELETE FROM job');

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
    bareJobs = () => createJobs({ pool, settings, types, notify: null });
    jobs.setGate({ before: async () => {}, after: async () => {} }); // هالملف بيختبر اللوحة بدون البنك: بوابات الفحص بملف gates.test.mjs
    const mcp = createMcp({ jobs, roles: types.roles });
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), jobs, mcp });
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

  it('الترحيل 007 إضافة بس وفيه تراجع يشتغل: الجدول بيروح والترحيلات القديمة بتضل', async () => {
    const before = (await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name NOT IN ('007_work_board.sql', '009_piece.sql', '010_piece_name.sql', '011_combo.sql', '012_gates.sql', '013_piece_model.sql', '014_download_index.sql', '015_verdict.sql')")).rows[0].n;
    expect((await pool.query("SELECT to_regclass('public.job') AS t")).rows[0].t).toBe('job');
    // الأحدث أول: جدول القطع (009) بيعتمد على جدول الشغل
    await pool.query(await readFile(new URL('../server/migrations/down/015_verdict.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/014_download_index.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/013_piece_model.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/012_gates.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/011_combo.sql', import.meta.url), 'utf8'));
    await pool.query(await readFile(new URL('../server/migrations/down/009_piece.sql', import.meta.url), 'utf8'));
    const down = await readFile(new URL('../server/migrations/down/007_work_board.sql', import.meta.url), 'utf8');
    await pool.query(down);
    expect((await pool.query("SELECT to_regclass('public.job') AS t")).rows[0].t).toBeNull();
    expect((await pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n).toBe(before);
    const { migrate } = await import('../server/db.mjs');
    expect(await migrate(pool)).toEqual(['007_work_board.sql', '009_piece.sql', '010_piece_name.sql', '011_combo.sql', '012_gates.sql', '013_piece_model.sql', '014_download_index.sql', '015_verdict.sql']); // بيرجع ينبني من جديد
    expect((await pool.query("SELECT to_regclass('public.job') AS t")).rows[0].t).toBe('job');
  });

  it('مفتاح هيرمز: بينعمل من الإعدادات مرة وحدة، بالنص مرة وحدة، وواحد فعّال لكل دور', async () => {
    expect(hermes).toMatch(/^msh_/);
    expect((await j('POST', '/api/jobs/keys', { body: { role: 'hermes' } })).status).toBe(409);
    expect((await j('POST', '/api/jobs/keys', { body: { role: 'admin' } })).status).toBe(422);
    const list = await j('GET', '/api/jobs/keys');
    expect(list.body.keys.find((k) => k.role === 'hermes').key).toMatchObject({ name: 'hermes' });
    expect(JSON.stringify(list.body)).not.toContain(hermes); // ما بيرجع المفتاح
    expect((await j('POST', '/api/jobs/keys', { body: { role: 'claude' }, token: hermes })).status).toBe(403); // توكن ما بيصنع مفاتيح
    expect((await j('GET', '/api/jobs/keys', { token: claude })).status).toBe(403);
  });

  it('جرّب الاتصال: الباب شغّال وبيعرض أدوات هيرمز بس', async () => {
    const r = await j('POST', '/api/jobs/keys/test', { body: { role: 'hermes' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, keyActive: true });
    expect(r.body.tools.sort()).toEqual(['fail_work', 'finish_work', 'heartbeat_work', 'take_work']);
  });

  it('مفتاح هيرمز ما بيطلع من لوحة الشغل: كل باب ثاني 403 أو 405، وما بيحط شغل', async () => {
    for (const [m, p] of [['GET', '/api/settings'], ['PUT', '/api/settings/sync.lookbackDays'], ['GET', '/api/events'], ['GET', '/api/tokens'], ['POST', '/api/tokens'], ['GET', '/api/products'], ['GET', '/api/links'], ['POST', '/api/links'], ['GET', '/api/vault'], ['PUT', '/api/vault/mediabuyer.token'], ['GET', '/api/import/counts'], ['POST', '/api/sync/run'], ['POST', '/api/connect/check'], ['GET', '/api/jobs'], ['POST', '/api/jobs'], ['GET', '/api/jobs/summary'], ['GET', '/api/jobs/keys'], ['POST', '/api/jobs/keys']]) {
      const r = await j(m, p, { token: hermes, body: m === 'GET' ? undefined : { x: 1 } });
      expect(r.status, `${m} ${p}`).toBe(403);
    }
    const tools = (await rpc(hermes, 'tools/list')).body.result.tools.map((t) => t.name).sort();
    expect(tools).toEqual(['fail_work', 'finish_work', 'heartbeat_work', 'take_work']);
    expect((await tool(hermes, 'put_work', { type: 'download' })).rpcError).toBeTruthy(); // أداة مش لهالمفتاح = مش موجودة
    expect((await tool(hermes, 'list_work')).rpcError).toBeTruthy();
    expect((await tool(hermes, 'get_everything')).rpcError).toBeTruthy();
  });

  it('مفتاح Claude بيحط شغل وبيشوف اللوحة بس؛ وما بيعدّل إعدادات ولا بيقرا مفاتيح', async () => {
    const put = await tool(claude, 'put_work', { type: 'scenario', ref: 'P-001', payload: { product: 'serum', shots: 3 } });
    expect(put.isError).toBe(false);
    expect(put.v).toMatchObject({ type: 'scenario', status: 'queued', role: 'hermes', fallbackRole: 'claude' });
    expect((await j('GET', '/api/settings', { token: claude })).status).toBe(403);
    expect((await j('GET', '/api/vault', { token: claude })).status).toBe(403);
    const rest = await j('POST', '/api/jobs', { token: claude, body: { type: 'download', ref: 'V-1' } });
    expect(rest.status).toBe(201);
    await reset();
  });

  it('أنواع غلط وبيانات زبون مرفوضة، والمحتوى مسطّح', async () => {
    const put = (body) => j('POST', '/api/jobs', { token: claude, body });
    expect((await put({ type: 'delete_everything' })).status).toBe(422);
    expect((await put({ type: 'music', ref: 'bad ref!' })).status).toBe(422);
    expect((await put({ type: 'music', payload: { phone: '0790000000' } })).body.error).toBe('customer_data');
    expect((await put({ type: 'music', payload: { customerName: 'x' } })).body.error).toBe('customer_data');
    expect((await put({ type: 'music', payload: { nested: { a: 1 } } })).body.error).toBe('bad_payload');
    expect((await put({ type: 'music', payload: ['x'] })).body.error).toBe('bad_payload');
    expect((await put({ type: 'music', payload: { text: 'x'.repeat(301) } })).body.error).toBe('bad_payload');
    expect(Number((await pool.query('SELECT count(*) FROM job')).rows[0].count)).toBe(0);
  });

  it('اتنين بياخدوا بنفس اللحظة: كل واحد شغلة غير الثانية (30 شغلة، 30 آخذ)', async () => {
    await reset();
    for (let i = 0; i < 30; i++) await jobs.put({ type: 'transcribe', ref: `V-${i}` }, 'test');
    const takers = await Promise.all(Array.from({ length: 30 }, (_, i) => tool(hermes, 'take_work', { types: ['transcribe'] }).then((r) => ({ i, r }))));
    const ids = takers.map((t) => t.r.v?.id).filter(Boolean);
    expect(ids.length).toBe(30);
    expect(new Set(ids).size).toBe(30); // ولا شغلة اتأخذت مرتين
    expect((await tool(hermes, 'take_work')).v).toBe('no_work');
    await reset();
  });

  it('شغلة وحدة وآخذين كتير: واحد بس بياخدها', async () => {
    await reset();
    await jobs.put({ type: 'download', ref: 'V-9' }, 'test');
    const rs = await Promise.all(Array.from({ length: 10 }, () => tool(hermes, 'take_work')));
    expect(rs.filter((r) => r.v?.id).length).toBe(1);
    expect(rs.filter((r) => r.v === 'no_work').length).toBe(9);
    await reset();
  });

  it('الدورة الكاملة: أخذ ← نبضة ← إنهاء برابط درايف؛ ورابط مو درايف مرفوض؛ مو صاحبها ما بيقدر', async () => {
    await reset();
    const put = await jobs.put({ type: 'download', ref: 'V-77', payload: { script: 'S-1' } }, 'test');
    const took = (await tool(hermes, 'take_work', { types: ['download'] })).v;
    expect(took).toMatchObject({ id: put.id, type: 'download', status: 'running', ref: 'V-77', attempts: 1, viaFallback: false });
    expect(took.heartbeat_every_minutes).toBe(5); // 20 دقيقة علوق ÷ 4
    expect((await tool(hermes, 'heartbeat_work', { id: took.id, progress: 'render 40%' })).v).toMatchObject({ status: 'running', progress: 'render 40%' });
    expect((await tool(hermes, 'finish_work', { id: took.id, drive_url: 'https://evil.example.com/x' })).v).toBe('bad_drive_url');
    expect((await tool(hermes, 'finish_work', { id: took.id, drive_url: 'http://drive.google.com/x' })).v).toBe('bad_drive_url');
    expect((await tool(hermes, 'finish_work', { id: took.id })).v).toBe('drive_url_required');
    // مفتاح هيرمز تاني ما بيقدر ينهي شغلة غيره
    await j('DELETE', `/api/tokens/${(await j('GET', '/api/jobs/keys')).body.keys.find((k) => k.role === 'hermes').key.id}`);
    const other = await mintKey('hermes');
    expect((await tool(other, 'finish_work', { id: took.id, drive_url: DRIVE })).v).toBe('not_yours');
    expect((await tool(other, 'heartbeat_work', { id: took.id })).v).toBe('not_yours');
    const fin = await tool(other === hermes ? hermes : other, 'take_work');
    expect(fin.v).toBe('no_work');
    // صاحبها القديم مفتاحه انلغى: نرجّع الاختبار بمفتاح جديد ونأخذ شغلة جديدة
    await reset();
    await jobs.put({ type: 'music', ref: 'V-78' }, 'test');
    const t2 = (await tool(other, 'take_work')).v;
    const done = await tool(other, 'finish_work', { id: t2.id, drive_url: DRIVE, result: 'صوت جاهز 0790000000' });
    expect(done.v).toMatchObject({ status: 'done', driveUrl: DRIVE });
    expect(done.v.result).not.toContain('0790000000'); // رقم يشبه تلفون بيتغطّى
    expect((await tool(other, 'finish_work', { id: t2.id, drive_url: DRIVE })).v).toBe('not_yours'); // مرتين لا
    hermes = other;
    await reset();
  });

  it('المفتاح الملغى بينرفض فوراً على كل الأبواب', async () => {
    expect(await mintKey('claude')).toBeUndefined(); // لسا في مفتاح Claude فعّال
    const id = (await j('GET', '/api/jobs/keys')).body.keys.find((k) => k.role === 'claude').key.id;
    expect((await rpc(claude, 'tools/list')).status).toBe(200);
    expect((await j('DELETE', `/api/tokens/${id}`)).status).toBe(200);
    expect((await rpc(claude, 'tools/list')).status).toBe(401);
    expect((await j('POST', '/api/jobs', { token: claude, body: { type: 'music' } })).status).toBe(401);
    claude = await mintKey('claude'); // بنعمل غيره: الاسم بيتحرّر بعد الإلغاء
    expect(claude).toMatch(/^msh_/);
    expect((await j('POST', '/api/jobs/keys/test', { body: { role: 'claude' } })).body.keyActive).toBe(true);
  });

  it('بدون مفتاح أو بمفتاح غلط: 401؛ وGET على البوابة 405؛ وجلسة المتصفح مرفوضة', async () => {
    const r = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(r.status).toBe(401);
    const bad = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer msh_' + 'x'.repeat(40) }, body: '{}' });
    expect(bad.status).toBe(401);
    expect((await j('GET', '/api/mcp', { token: hermes })).status).toBe(405);
    expect((await j('POST', '/api/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).status).toBe(200); // جلسة أحمد (كوكي): تكافؤ مع المفاتيح
  });

  it('بروتوكول MCP: initialize وping وإشعار وطلب غلط وبدون JSON', async () => {
    const init = await rpc(hermes, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    expect(init.body.result).toMatchObject({ protocolVersion: '2025-03-26', serverInfo: { name: 'almashhad' }, capabilities: { tools: {} } });
    expect((await rpc(hermes, 'initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion).toBe('2025-06-18');
    expect((await rpc(hermes, 'ping')).body.result).toEqual({});
    expect((await rpc(hermes, 'nope')).body.error.code).toBe(-32601);
    const note = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${hermes}` }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    expect(note.status).toBe(202);
    const junk = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${hermes}` }, body: '{not json' });
    expect(junk.status).toBe(400);
    const arr = await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${hermes}` }, body: '[]' });
    expect(arr.status).toBe(400);
  });

  it('فشلت: «بدّه إيد» + إشعار لأحمد؛ ورجّعها أحمد للطابور وانأخذت من جديد', async () => {
    await reset();
    alerts.length = 0;
    await jobs.put({ type: 'download', ref: 'V-5' }, 'test');
    const t = (await tool(hermes, 'take_work')).v;
    expect((await tool(hermes, 'fail_work', { id: t.id })).v).toBe('reason_required');
    const f = await tool(hermes, 'fail_work', { id: t.id, reason: 'الرابط بدّه تسجيل دخول' });
    expect(f.v).toMatchObject({ status: 'needs_hand', handReason: 'الرابط بدّه تسجيل دخول' });
    expect(alerts.length).toBe(1);
    expect(alerts[0]).toContain('تنزيل');
    expect(alerts[0]).toContain('V-5');
    expect((await j('GET', '/api/jobs/summary')).body.summary.needs_hand).toBe(1);
    expect((await tool(hermes, 'take_work')).v).toBe('no_work'); // «بدّه إيد» ما بتنأخذ لحالها من هيرمز
    expect((await j('POST', `/api/jobs/${t.id}/requeue`, { token: hermes, body: {} })).status).toBe(403); // أحمد بس
    const rq = await j('POST', `/api/jobs/${t.id}/requeue`, { body: {} });
    expect(rq.status).toBe(200);
    const again = (await tool(hermes, 'take_work')).v;
    expect(again).toMatchObject({ id: t.id, attempts: 2 });
    await reset();
  });

  it('فشل الإشعار ما بيمنع تسجيل الفشل ولا بيطلع بالرد', async () => {
    await reset();
    notifyFails = true;
    try {
      await jobs.put({ type: 'music', ref: 'V-6' }, 'test');
      const t = (await tool(hermes, 'take_work')).v;
      const before = (await pool.query("SELECT coalesce(max(id), 0) AS id FROM events WHERE verb = 'job.alert'")).rows[0].id;
      const f = await tool(hermes, 'fail_work', { id: t.id, reason: 'حصة الصوت خلصت' });
      expect(f.v.status).toBe('needs_hand');
      // الإشعار بيطلع بدون انتظار (المنفّذ ما بيستنى تيليجرام) فبننتظر يتسجّل حدثه بدل ما نفترض إنه سبق
      let summary;
      for (let i = 0; i < 100 && summary === undefined; i += 1) { // تقني: حتى 5 ثواني انتظار بالاختبار
        summary = (await pool.query("SELECT summary FROM events WHERE verb = 'job.alert' AND id > $1 ORDER BY id DESC LIMIT 1", [before])).rows[0]?.summary;
        if (summary === undefined) await new Promise((r) => setTimeout(r, 50)); // تقني: 50 مللي ثانية بين المحاولات
      }
      expect(summary).toMatch(/^failed:/);
    } finally {
      notifyFails = false; // حتى لو فشل التأكيد ما بنخرّب الاختبارات اللي بعده
    }
    await reset();
  });

  it('علقت 20 دقيقة بلا نبضة ← «بدّه إيد» + إشعار؛ وسيناريو علق: Claude بياخده؛ والنبضة بتأجّل العلوق', async () => {
    await reset();
    alerts.length = 0;
    await jobs.put({ type: 'download', ref: 'V-10' }, 'test');
    await jobs.put({ type: 'scenario', ref: 'P-2' }, 'test');
    await jobs.put({ type: 'music', ref: 'V-11' }, 'test');
    const m = (await tool(hermes, 'take_work', { types: ['download'] })).v;
    const c = (await tool(hermes, 'take_work', { types: ['scenario'] })).v;
    const v = (await tool(hermes, 'take_work', { types: ['music'] })).v;
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '19 minutes' WHERE id = ANY($1)", [[m.id, c.id, v.id]]);
    expect(await jobs.sweep()).toBe(0); // 19 دقيقة: لسا
    await tool(hermes, 'heartbeat_work', { id: v.id });
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '21 minutes' WHERE id IN ($1, $2)", [m.id, c.id]);
    expect(await jobs.sweep()).toBe(2);
    expect(alerts.length).toBe(1); // رسالة وحدة للدفعة كلها
    expect(alerts[0]).toContain('تنزيل');
    expect(alerts[0]).toContain('سيناريو');
    const rows = Object.fromEntries((await pool.query('SELECT id, status, hand_kind FROM job')).rows.map((r) => [r.id, r]));
    expect(rows[m.id]).toMatchObject({ status: 'needs_hand', hand_kind: 'stuck' });
    expect(rows[v.id].status).toBe('running'); // النبضة أنقذتها
    // كل أنواع الشغل بديلها Claude: العالق (التنزيل) واللقطات الاتنين بيأخدهم
    const got = [(await tool(claude, 'take_work')).v, (await tool(claude, 'take_work')).v];
    expect(got.map((x) => x.id).sort()).toEqual([c.id, m.id].sort());
    expect(got.every((x) => x.viaFallback === true)).toBe(true);
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    // هيرمز القديم ما بيقدر ينهي شغلة أخدها Claude
    expect((await tool(hermes, 'finish_work', { id: c.id, drive_url: DRIVE })).v).toBe('not_yours');
    expect((await tool(hermes, 'finish_work', { id: m.id, drive_url: DRIVE, result: 'خلص' })).v).toBe('not_yours');
    // Claude بينهي اللي أخدها
    expect((await tool(claude, 'finish_work', { id: m.id, drive_url: DRIVE, result: 'خلص' })).v).toMatchObject({ status: 'done' });
    await reset();
  });

  it('منتظرة وما حدا أخدها 60 دقيقة (هيرمز واقف) ← «بدّه إيد»', async () => {
    await reset();
    alerts.length = 0;
    const p = await jobs.put({ type: 'scenario', ref: 'V-12' }, 'test');
    await pool.query("UPDATE job SET queued_at = now() - interval '59 minutes' WHERE id = $1", [p.id]);
    expect(await jobs.sweep()).toBe(0);
    await pool.query("UPDATE job SET queued_at = now() - interval '61 minutes' WHERE id = $1", [p.id]);
    expect(await jobs.sweep()).toBe(1);
    expect((await pool.query('SELECT status, hand_kind FROM job WHERE id = $1', [p.id])).rows[0]).toMatchObject({ status: 'queued', hand_kind: null }); // تنبيه بس: بتضل منتظرة
    expect(alerts.length).toBe(1);
    expect(await jobs.sweep()).toBe(0); // التنبيه مرة وحدة
    expect(alerts.length).toBe(1);
    expect((await tool(hermes, 'take_work')).v).toMatchObject({ id: p.id }); // لما هيرمز يرجع بياخدها عادي
    await reset();
  });

  it('منتظرة وما حدا أخدها: Claude بياخدها بعد المدة بس (قاعدة أحمد: أي خطوة عالقة بتنعمل)', async () => {
    await reset();
    const p = await jobs.put({ type: 'download', ref: 'V-14' }, 'test'); // هيرمز + بديل Claude
    const own = await jobs.put({ type: 'voiceover', ref: 'V-15' }, 'test'); // Claude أصلاً
    await pool.query("UPDATE job SET queued_at = now() - interval '59 minutes' WHERE id = $1", [p.id]);
    expect((await tool(claude, 'take_work')).v).toMatchObject({ id: own.id, viaFallback: false }); // قبل المدة: بس شغله
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    await pool.query("UPDATE job SET queued_at = now() - interval '61 minutes' WHERE id = $1", [p.id]);
    const got = (await tool(claude, 'take_work')).v;
    expect(got).toMatchObject({ id: p.id, viaFallback: true, status: 'running' });
    expect((await pool.query("SELECT role, taken_by FROM job WHERE id = $1", [p.id])).rows[0].role).toBe('claude');
    expect((await tool(hermes, 'take_work')).v).toBe('no_work'); // أخدها Claude
    expect((await pool.query("SELECT summary FROM events WHERE verb = 'job.take' ORDER BY id DESC LIMIT 1")).rows[0].summary).toContain('(fallback, waiting)');
    // شغل الدور نفسه مش بديل، وبيجي قبل شغل البديل العتيق
    const mine = await jobs.put({ type: 'download', ref: 'V-17' }, 'test');
    const old = await jobs.put({ type: 'voiceover', ref: 'V-18' }, 'test');
    await pool.query("UPDATE job SET queued_at = now() - interval '120 minutes' WHERE id = $1", [mine.id]);
    expect((await tool(hermes, 'take_work')).v).toMatchObject({ id: mine.id, viaFallback: false });
    expect((await pool.query("SELECT summary FROM events WHERE verb = 'job.take' ORDER BY id DESC LIMIT 1")).rows[0].summary).not.toContain('(fallback');
    expect(old.id).toBeTruthy();
    const old2 = await jobs.put({ type: 'download', ref: 'V-19' }, 'test'); // بديلها Claude وعتيقة، وClaude عنده شغلة أصلية أحدث
    await pool.query("UPDATE job SET queued_at = now() - interval '200 minutes' WHERE id = $1", [old2.id]);
    expect((await tool(claude, 'take_work')).v).toMatchObject({ id: old.id, viaFallback: false }); // أصلية أول
    expect((await tool(claude, 'take_work')).v).toMatchObject({ id: old2.id, viaFallback: true });
    // شغلة Claude أصلاً ما بيطلع منها بديل لهيرمز
    const c = await jobs.put({ type: 'clip_check', ref: 'V-16' }, 'test');
    await pool.query("UPDATE job SET queued_at = now() - interval '300 minutes' WHERE id = $1", [c.id]);
    expect((await tool(hermes, 'take_work')).v).toBe('no_work');
    await reset();
  });

  it('إعدادات العلوق: أحمد بس بيغيّرها، والتغيير بيطبّق فوراً', async () => {
    expect((await j('PUT', '/api/settings/jobs.stuckMinutes', { token: claude, body: { value: 1 } })).status).toBe(403);
    expect((await j('PUT', '/api/settings/jobs.stuckMinutes', { body: { value: 5 } })).status).toBe(200);
    await reset();
    await jobs.put({ type: 'download', ref: 'V-13' }, 'test');
    const m = (await tool(hermes, 'take_work')).v;
    expect(m.heartbeat_every_minutes).toBe(1);
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '6 minutes'");
    expect(await jobs.sweep()).toBe(1);
    expect((await j('PUT', '/api/settings/jobs.stuckMinutes', { body: { value: 20 } })).status).toBe(200);
    await reset();
  });

  it('كل نداء بيغيّر شي بينسجّل بالسجل باسم المفتاح، وبدون أسرار', async () => {
    await reset();
    const before = Number((await pool.query('SELECT max(id) FROM events')).rows[0].max);
    await jobs.put({ type: 'music', ref: 'V-14' }, 'token:claude-board#x');
    const t = (await tool(hermes, 'take_work')).v;
    await tool(hermes, 'heartbeat_work', { id: t.id, progress: 'نص التقدّم' });
    await tool(hermes, 'finish_work', { id: t.id, drive_url: DRIVE, result: 'تم' });
    const ev = (await pool.query('SELECT actor, verb, summary FROM events WHERE id > $1 ORDER BY id', [before])).rows;
    expect(ev.map((e) => e.verb)).toEqual(['job.put', 'job.take', 'job.progress', 'job.finish']);
    expect(ev[1].actor).toMatch(/^token:hermes#/);
    expect(JSON.stringify(ev)).not.toContain(hermes);
    await reset();
  });

  it('ميوز ما تغيّر: توكنه بالروابط شغّال زي قبل، وما بيلمس اللوحة', async () => {
    expect((await j('GET', '/api/links', { token: muse })).status).toBe(200);
    expect((await j('POST', '/api/links', { token: muse, body: { url: 'https://youtu.be/AAAAAAAAAAB' } })).status).toBe(201);
    expect((await j('GET', '/api/products', { token: muse })).status).toBe(200);
    expect((await j('GET', '/api/jobs', { token: muse })).status).toBe(403);
    expect((await j('POST', '/api/jobs/take', { token: muse, body: {} })).status).toBe(403);
    expect((await rpc(muse, 'tools/list')).body.result.tools).toEqual([]); // ما عنده أدوات لوحة
    expect((await tool(muse, 'take_work')).rpcError).toBeTruthy();
  });

  it('أحمد (جلسة) بيشوف اللوحة وبيلغي ويسكّر بإيده؛ والجلسة ما بتاخد شغل', async () => {
    await reset();
    const a = await jobs.put({ type: 'download', ref: 'V-20' }, 'test');
    const b = await jobs.put({ type: 'download', ref: 'V-21' }, 'test');
    expect((await j('POST', '/api/jobs/take', { body: {} })).status).toBe(422); // الجلسة بتحمل الدورين: لازم role صريح
    expect((await j('POST', '/api/jobs/take', { body: { role: 'admin' } })).status).toBe(422);
    expect((await j('GET', '/api/jobs?status=queued')).body.jobs.length).toBe(2);
    expect((await j('GET', '/api/jobs?status=wrong')).status).toBe(422);
    expect((await j('POST', `/api/jobs/${a.id}/cancel`, { body: {} })).body.job.status).toBe('canceled');
    const t = (await tool(hermes, 'take_work')).v;
    expect(t.id).toBe(b.id);
    await tool(hermes, 'fail_work', { id: t.id, reason: 'x' });
    const d = await j('POST', `/api/jobs/${b.id}/done`, { body: { driveUrl: DRIVE, result: 'سكّرتها بإيدي' } });
    expect(d.body.job).toMatchObject({ status: 'done', driveUrl: DRIVE });
    expect((await j('POST', `/api/jobs/${b.id}/done`, { body: {} })).status).toBe(404); // مو «بدّها إيد» هلق
    await reset();
  });

  it('Claude بيفشّل لقطات بديلة: ما بترجع له بحلقة، وبتضل «بدّها إيد»', async () => {
    await reset();
    await jobs.put({ type: 'scenario', ref: 'P-3' }, 'test');
    const c = (await tool(hermes, 'take_work', { types: ['scenario'] })).v;
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '25 minutes' WHERE id = $1", [c.id]);
    await jobs.sweep();
    expect((await tool(claude, 'take_work')).v).toMatchObject({ id: c.id, viaFallback: true });
    expect((await tool(claude, 'fail_work', { id: c.id, reason: 'no credits' })).v).toMatchObject({ status: 'needs_hand', handKind: 'failed' });
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    expect((await tool(hermes, 'take_work')).v).toBe('no_work'); // وما بترجع لطابور هيرمز لحالها
    await reset();
  });

  it('محتوى كبير أو شبه تلفون أو نوع «constructor»: 422 مش 500', async () => {
    await reset();
    const put = (body) => j('POST', '/api/jobs', { token: claude, body });
    expect((await put({ type: 'download', payload: { a: 'x'.repeat(1500), b: 'y'.repeat(1500) } })).status).toBe(422);
    expect((await put({ type: 'download', ref: '0791234567' })).status).toBe(422);
    expect((await put({ type: 'download', ref: 'V-1', payload: { note: 'اتصل ٠٧٩ ١٢٣ ٤٥٦٧' } })).status).toBe(422);
    expect((await put({ type: 'download', ref: 'V-1', payload: { note: 'bad\u0000char' } })).status).toBe(422);
    for (const type of ['constructor', '__proto__', 'toString']) {
      const r = await put({ type });
      expect(r.status, type).toBe(422);
      expect(r.body.error).toBe('bad_type');
    }
    expect((await put({ type: 'download', ref: 'V-1', payload: { note: 'عادي' } })).status).toBe(201);
    await reset();
  });

  it('حدود المحتوى: قرب 2000 حرف بالقاعدة = 422 مش 500؛ نص مكسور وأرقام بفواصل غريبة مرفوضة', async () => {
    await reset();
    const put = (body) => j('POST', '/api/jobs', { token: claude, body });
    const near = {};
    for (let i = 0; i < 19; i += 1) near[`k${String.fromCharCode(97 + i)}`] = 'x'.repeat(100); // نحو 2000 بنص jsonb
    const r = await put({ type: 'download', payload: near });
    expect([201, 422]).toContain(r.status); // أبداً 500
    for (let n = 15; n <= 19; n += 1) {
      const p = Object.fromEntries(Object.entries(near).slice(0, n));
      expect((await put({ type: 'download', payload: p })).status, `${n} keys`).not.toBe(500);
    }
    for (const note of ['079_123_4567', '079,123,4567', '079*123*4567', '٠٧٩ ١٢٣ ٤٥٦٧', '０７９１２３４５６７', '079\u200b123\u200b4567', '\ud800 x']) {
      expect((await put({ type: 'download', payload: { note } })).status, JSON.stringify(note)).toBe(422);
    }
    expect((await put({ type: 'download', payload: { n: 1e-7 } })).status).toBe(422);
    await reset();
  });

  it('إلغاء شغلة شغّالة: نبضة وإنهاء المنفّذ بعدها مرفوضين؛ وإشعارات الفشل بسقف بالدقيقة', async () => {
    await reset();
    alerts.length = 0;
    await jobs.put({ type: 'download', ref: 'V-60' }, 'test');
    const m = (await tool(hermes, 'take_work')).v;
    expect((await j('POST', `/api/jobs/${m.id}/cancel`, { body: {} })).status).toBe(200);
    expect((await tool(hermes, 'heartbeat_work', { id: m.id })).v).toBe('not_yours');
    expect((await tool(hermes, 'finish_work', { id: m.id, drive_url: DRIVE })).v).toBe('not_yours');
    for (let i = 0; i < 9; i += 1) {
      await jobs.put({ type: 'download', ref: `F-${i}` }, 'test');
      const t = (await tool(hermes, 'take_work')).v;
      await tool(hermes, 'fail_work', { id: t.id, reason: 'x' });
    }
    await new Promise((r) => setTimeout(r, 200)); // الإشعار بدون انتظار
    expect(alerts.length).toBeLessThanOrEqual(5);
    await reset();
  });

  it('إيميل أحمد (جلسة) ما بيطلع لتوكن Claude بقائمة الشغل', async () => {
    await reset();
    const j1 = await jobs.put({ type: 'download', ref: 'V-61' }, 'owner@example.test');
    const seen = (await j('GET', `/api/jobs?limit=5`, { token: claude })).body.jobs[0];
    expect(seen.id).toBe(j1.id);
    expect(seen.putBy).toBe('owner'); // الإيميل ما بيطلع
    await reset();
  });

  it('معرّف مو UUID عبر MCP: «مش موجود» مش خطأ داخلي', async () => {
    expect((await tool(hermes, 'heartbeat_work', { id: 'not-a-uuid' })).v).toBe('not_found');
    expect((await tool(hermes, 'finish_work', { id: "1'; DROP TABLE job;--", drive_url: DRIVE })).v).toBe('not_found');
  });

  it('علقت ثم رجعت النبضة: بترجع شغّالة (job.revive)؛ وهيرمز المتأخر ما بيلمس شغلة أخدها غيره', async () => {
    await reset();
    await jobs.put({ type: 'download', ref: 'V-20' }, 'test');
    const m = (await tool(hermes, 'take_work')).v;
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '30 minutes'");
    await jobs.sweep();
    expect((await tool(hermes, 'heartbeat_work', { id: m.id, progress: 'still' })).v).toMatchObject({ status: 'running' });
    expect((await pool.query("SELECT count(*)::int AS n FROM events WHERE verb = 'job.revive'")).rows[0].n).toBeGreaterThan(0);
    // علقت من جديد وأحمد رجّعها وانأخذت مرة تانية: attempts بيزيد
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '30 minutes'");
    await jobs.sweep();
    expect((await j('POST', `/api/jobs/${m.id}/requeue`, { body: {} })).status).toBe(200);
    expect((await tool(hermes, 'take_work')).v).toMatchObject({ id: m.id, attempts: 2 });
    await reset();
  });

  it('أحمد بيرجّع الملغاة للطابور؛ وعدّادات اللوحة: المفتوحة + خلصت آخر 24 ساعة بس', async () => {
    await reset();
    const a = await jobs.put({ type: 'music', ref: 'V-30' }, 'test');
    expect((await j('POST', `/api/jobs/${a.id}/cancel`, { body: {} })).status).toBe(200);
    expect((await j('POST', `/api/jobs/${a.id}/requeue`, { body: {} })).body.job).toMatchObject({ status: 'queued' });
    await jobs.put({ type: 'music', ref: 'V-31' }, 'test');
    const t = (await tool(hermes, 'take_work')).v;
    await tool(hermes, 'finish_work', { id: t.id, drive_url: DRIVE, result: 'ok' });
    await pool.query("UPDATE job SET finished_at = now() - interval '3 days' WHERE id = $1", [t.id]);
    const sum = (await j('GET', '/api/jobs/summary')).body.summary;
    expect(sum).toMatchObject({ queued: 1, running: 0, needs_hand: 0, done: 0 });
    await reset();
  });

  it('take_work بدور: مفتاح بدورين لازم يسمّي الدور، والدور اللي مو عنده مرفوض', async () => {
    await reset();
    await jobs.put({ type: 'download', ref: 'V-40' }, 'test');
    const both = (await j('POST', '/api/tokens', { body: { name: 'both-roles', scopes: ['jobs:hermes', 'jobs:claude'] } })).body.token;
    const none = await tool(both, 'take_work');
    expect(none.isError || none.rpcError).toBeTruthy(); // بدون دور: رفض
    expect((await tool(both, 'take_work', { role: 'claude' })).v).toBe('no_work'); // التنزيل مو لClaude
    expect((await tool(both, 'take_work', { role: 'hermes' })).v).toMatchObject({ type: 'download' });
    // مفتاح بدور وحد: الاسم ما بيغيّر شي
    await jobs.put({ type: 'download', ref: 'V-41' }, 'test');
    expect((await tool(hermes, 'take_work', { role: 'claude' })).v).toMatchObject({ type: 'download', viaFallback: false });
    await reset();
  });

  it('الإنهاء والكنس بنفس اللحظة: واحد بس بينتصر والحالة ما بتخرب', async () => {
    await reset();
    await jobs.put({ type: 'download', ref: 'V-50' }, 'test');
    const m = (await tool(hermes, 'take_work')).v;
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '30 minutes'");
    const [, f] = await Promise.all([jobs.sweep(), tool(hermes, 'finish_work', { id: m.id, drive_url: DRIVE, result: 'ok' })]);
    expect(typeof f.v === 'string' || f.v?.status === 'done').toBe(true);
    const st = (await pool.query('SELECT status, hand_kind, finished_at FROM job WHERE id = $1', [m.id])).rows[0];
    expect(['done', 'needs_hand']).toContain(st.status);
    if (st.status === 'done') expect(st.finished_at).not.toBeNull();
    else expect(st.hand_kind).toBe('stuck');
    await reset();
  });

  it('قيود القاعدة: ما في شغلة شغّالة بلا آخذ ولا منتهية بلا وقت', async () => {
    await expect(pool.query("INSERT INTO job (type, role, put_by, status) VALUES ('music', 'hermes', 't', 'running')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO job (type, role, put_by, status) VALUES ('music', 'hermes', 't', 'done')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO job (type, role, put_by, drive_url) VALUES ('music', 'hermes', 't', 'javascript:alert(1)')")).rejects.toThrow();
  });

  it('حالة تنزيل كل رابط: آخر شغلة إلو، و«ما نزلوا» بتجمع الفاشل والعالق والملغي (ولا رابط بيضيع ساكت)', async () => {
    await reset();
    for (const code of ['L1', 'L2', 'L3', 'L4', 'L5']) await jobs.put({ type: 'download', ref: code, payload: { source: code } }, 'test');
    const take = async () => (await tool(hermes, 'take_work', { types: ['download'] })).v;
    const a = await take(); // L1: نزل
    expect((await tool(hermes, 'finish_work', { id: a.id, drive_url: DRIVE })).v.status).toBe('done');
    const b = await take(); // L2: فشل بسبب
    await tool(hermes, 'fail_work', { id: b.id, reason: 'المنصة رفضت التنزيل' });
    const c = await take(); // L3: عم ينزل
    expect(c.status).toBe('running');
    await jobs.cancel((await take()).id, 'test'); // L4: انلغى
    const r = (await j('GET', '/api/jobs/downloads', { token: claude })).body;
    const st = Object.fromEntries(r.links.map((l) => [l.link, l.state]));
    expect(st).toEqual({ L1: 'done', L2: 'failed', L3: 'running', L4: 'canceled', L5: 'queued' });
    expect(r.counts).toMatchObject({ done: 1, failed: 1, running: 1, canceled: 1, queued: 1 });
    expect(r.notDownloaded.map((l) => l.link).sort()).toEqual(['L2', 'L4']);
    expect(r.notDownloaded.find((l) => l.link === 'L2').reason).toBe('المنصة رفضت التنزيل');
    // محاولة تانية (Claude بياخد الفاشل) بتغيّر حالته: آخر شغلة هي اللي بتحسب
    const retry = (await tool(claude, 'take_work', { types: ['download'] })).v;
    expect(retry).toMatchObject({ viaFallback: true });
    expect((await j('GET', '/api/jobs/downloads')).body.links.find((l) => l.link === 'L2').state).toBe('running');
    expect((await j('GET', '/api/jobs/downloads', { token: hermes })).status).toBe(403);
    // علوق: بلا نبضة ← الكنس بيحوّلها «علقت» وبتنعدّ بـ«ما نزلوا»؛ والحدّ ما بيطيّح اللي ما نزل
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '1 day' WHERE id = $1", [retry.id]);
    await jobs.sweep();
    const stuck = (await j('GET', '/api/jobs/downloads?limit=1', { token: claude })).body;
    expect(stuck.counts).toMatchObject({ stuck: 1, failed: 0 });
    expect(stuck.links.length).toBe(1);
    expect(stuck.links[0].state === 'stuck' || stuck.links[0].state === 'canceled').toBe(true); // اللي ما نزل أول
    expect(stuck.notDownloaded.length).toBe(1);
  });

  // آخر اختبار: بيرسل إشعارات، وما بيعتمد على حدّها (5 بالدقيقة) ولا بيشغل غيره
  it('قاعدة أحمد: كل نوع إله منفّذ واحد (هيرمز أو Claude)، وشغل هيرمز بديله Claude: الفاشل والعالق بيروح لطابور Claude', async () => {
    await reset();
    const def = await jobs.types();
    const mine = Object.keys(def).filter((k) => def[k].role === 'hermes');
    const claudes = Object.keys(def).filter((k) => def[k].role === 'claude');
    expect(mine.length + claudes.length).toBe(Object.keys(def).length);
    for (const k of mine) expect(def[k].fallbackRole, k).toBe('claude');
    expect(claudes.sort()).toEqual(['clip_check', 'flow_clip', 'montage', 'voiceover']);
    // شغل Claude بياخده Claude مباشرة، وهيرمز ما بيشوفه
    for (const type of claudes) await jobs.put({ type, ref: `CL-${type}` }, 'test');
    expect((await tool(hermes, 'take_work')).v).toBe('no_work');
    const direct = [];
    for (let i = 0; i < claudes.length; i++) direct.push((await tool(claude, 'take_work')).v);
    expect(direct.map((x) => x.type).sort()).toEqual(claudes.sort());
    expect(direct.every((x) => x.viaFallback === false)).toBe(true);
    await reset();
    for (const type of mine) await jobs.put({ type, ref: `FB-${type}` }, 'test');
    for (const type of mine) {
      const t = (await tool(hermes, 'take_work', { types: [type] })).v;
      expect(t.type).toBe(type);
    }
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '21 minutes'"); // علقوا كلهم: رسالة وحدة للدفعة
    expect(await jobs.sweep()).toBe(mine.length);
    const taken = [];
    for (let i = 0; i < mine.length; i++) taken.push((await tool(claude, 'take_work')).v);
    expect(taken.map((x) => x.type).sort()).toEqual(mine.sort());
    expect(taken.every((x) => x.viaFallback)).toBe(true);
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    // مسار الفشل (مش العلوق بس) لنوع غير اللقطات: ما في حلقة، ولا حدا بياخدها بعد فشل Claude
    await jobs.put({ type: 'music', ref: 'FB-voice-2' }, 'test');
    const v = (await tool(hermes, 'take_work', { types: ['music'] })).v;
    expect((await tool(hermes, 'fail_work', { id: v.id, reason: 'تعطّل' })).v).toMatchObject({ status: 'needs_hand' });
    const cv = (await tool(claude, 'take_work')).v;
    expect(cv).toMatchObject({ id: v.id, viaFallback: true });
    expect((await tool(claude, 'fail_work', { id: v.id, reason: 'تعطّل كمان' })).v).toMatchObject({ status: 'needs_hand' });
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    expect((await tool(hermes, 'take_work')).v).toBe('no_work');
    await reset();
  });

  it('شغل Claude ما إله بديل: فشل أو علق ← «بدّه إيد» لأحمد وما حدا بياخده؛ وفحص اللقطة بلا رابط درايف بينقبل والمونتاج لأ', async () => {
    await reset();
    await jobs.put({ type: 'flow_clip', ref: 'CF-1' }, 'test');
    await jobs.put({ type: 'montage', ref: 'CF-2' }, 'test');
    const f = (await tool(claude, 'take_work', { types: ['flow_clip'] })).v;
    expect((await tool(claude, 'fail_work', { id: f.id, reason: 'فلو وقف' })).v).toMatchObject({ status: 'needs_hand' });
    const m = (await tool(claude, 'take_work', { types: ['montage'] })).v;
    await pool.query("UPDATE job SET heartbeat_at = now() - interval '21 minutes' WHERE id = $1", [m.id]);
    expect(await jobs.sweep()).toBe(1);
    const rows = Object.fromEntries((await pool.query('SELECT id, status, hand_kind, fallback_role FROM job')).rows.map((r) => [r.id, r]));
    expect(rows[f.id]).toMatchObject({ status: 'needs_hand', hand_kind: 'failed', fallback_role: null });
    expect(rows[m.id]).toMatchObject({ status: 'needs_hand', hand_kind: 'stuck', fallback_role: null });
    expect((await tool(claude, 'take_work')).v).toBe('no_work');
    expect((await tool(hermes, 'take_work')).v).toBe('no_work');
    // أحمد بيرجّعها للطابور: بترجع لClaude
    expect((await j('POST', `/api/jobs/${f.id}/requeue`, { body: {} })).status).toBe(200);
    expect((await tool(claude, 'take_work')).v).toMatchObject({ id: f.id, viaFallback: false });
    // فحص اللقطة: الإنهاء بلا رابط درايف، أما المونتاج فلازم رابط
    await jobs.put({ type: 'clip_check', ref: 'CF-3', payload: { clip: 'x' } }, 'test');
    const c = (await tool(claude, 'take_work', { types: ['clip_check'] })).v;
    expect((await tool(claude, 'finish_work', { id: c.id, result: 'نجح' })).v).toMatchObject({ status: 'done' });
    await jobs.put({ type: 'montage', ref: 'CF-4' }, 'test');
    const m2 = (await tool(claude, 'take_work', { types: ['montage'] })).v;
    expect((await tool(claude, 'finish_work', { id: m2.id, result: 'خلص' })).v).toBe('drive_url_required');
    await reset();
  });
  it('نوع إله بوابة بلا بوابة مركّبة: الإنهاء بيفشل بدل ما يفتح بصمت', async () => {
    await reset();
    const bare = bareJobs();
    await bare.put({ type: 'clip_check', ref: 'G-1' }, 'test');
    const t = await bare.take({ role: 'claude' }, 'tok');
    await expect(bare.finish(t.id, 'tok', {})).rejects.toMatchObject({ message: 'gate_missing', status: 500 });
    await reset();
  });
});
