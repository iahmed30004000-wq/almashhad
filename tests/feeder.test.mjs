// الماكينة بتغذّي حالها: سلسلة (رابط ← تنزيل ← قص ← تصنيف)، الناقص (سيناريو وموسيقى)، إنذار اللوحة الفاضية، ومفاتيحها مطفية بالبداية.
// وتكافؤ الجلسة (أحمد) مع مفاتيح المنفّذين، ومفتاح ميوز بروابط بس. قاعدة حقيقية؛ تيليجرام مبدّل بمحاكي.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const fid = (id) => id.replace(/-/g, '').replace(/[0-9]/g, (d) => 'ghijklmnop'[d]); // نفس تحويل الماكينة: حروف بس
const DRIVE = 'https://drive.google.com/file/d/abc123/view';

describe.skipIf(!DB)('الماكينة بتغذّي حالها', () => {
  let pool, server, base, cookie, jobs, links, settings, feeder, clock, sent, bank;
  const set = (k, v) => settings.set(k, v, 'test');
  const on = async (...ks) => {
    for (const k of ['feed.chain', 'feed.gap', 'feed.alarm']) await set(k, ks.includes(k) ? 1 : 0);
  };
  const jr = async (method, path, body, token) => {
    const r = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }), origin: base },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const count = async (type) => (await pool.query('SELECT count(*)::int AS n FROM job WHERE type = $1', [type])).rows[0].n;
  const reset = async () => {
    await pool.query('DELETE FROM piece; DELETE FROM job; DELETE FROM feed_state; DELETE FROM link');
    clock.t = new Date(); // وقت حقيقي: وقت وضع الشغلات بالقاعدة حقيقي، والمقارنة معه
    sent.length = 0;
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
    const { createMcp } = await import('../server/mcp.mjs');
    const { createPieces } = await import('../server/pieces.mjs');
    const { createBank } = await import('../server/bank.mjs');
    const { createFeeder } = await import('../server/feeder.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const tokens = createTokens({ pool });
    links = createLinks({ pool, resolve: async (u) => ({ url: u }) });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const types = JSON.parse(await readFile(new URL('../server/jobtypes.json', import.meta.url), 'utf8'));
    const pieceTypes = JSON.parse(await readFile(new URL('../server/piecetypes.json', import.meta.url), 'utf8'));
    sent = [];
    const notify = { send: async (line) => (sent.push(line), { sent: true }) };
    jobs = createJobs({ pool, settings, types, notify });
    const pieces = createPieces({ pool, jobs, types: pieceTypes });
    bank = createBank({ pool, settings, jobs, types: pieceTypes });
    const mcp = createMcp({ jobs, pieces, bank, version: 'test', roles: types.roles });
    clock = { t: new Date('2026-12-14T10:00:00Z') };
    feeder = createFeeder({ pool, settings, jobs, bank, notify, reasons: types.reasons, now: () => clock.t });
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, jobs, mcp, pieces, bank, feeder });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    await links.saveProduct({ code: 'RDY01', name: 'منتج تجريبي', kind: 'exact', active: true }, 'test');
    await links.saveProduct({ code: 'OFF02', name: 'منتج موقوف', kind: 'exact', active: false }, 'test');
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('كل المفاتيح مطفية بالبداية: ما بتعمل شي، حتى مع رابط وناقص', async () => {
    await reset();
    await links.addLink({ url: 'https://youtu.be/AAAAAAAAAAB', productCode: 'RDY01' }, 'test');
    expect(await settings.get('feed.chain')).toBe(0);
    expect(await settings.get('feed.gap')).toBe(0);
    expect(await settings.get('feed.alarm')).toBe(0);
    expect(await feeder.run()).toEqual({ off: true });
    expect((await pool.query('SELECT count(*)::int AS n FROM job')).rows[0].n).toBe(0);
  });

  it('السلسلة: رابط ← تنزيل ← قص ← تصنيف، كل خطوة مرة وحدة، وبلا تكرار بحلقة ثانية', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.chainBackDays', 1);
    const l = await links.addLink({ url: 'https://youtu.be/AAAAAAAAAAB', productCode: 'RDY01' }, 'test');
    expect(l.status).toBe(201);
    const r1 = await feeder.run();
    expect(r1.download).toBe(1);
    expect(await feeder.run()).toMatchObject({ skipped: 0 });
    expect(await count('download')).toBe(1); // ما تكرّر
    const dl = (await pool.query("SELECT * FROM job WHERE type = 'download'")).rows[0];
    expect(dl.put_by).toBe('token:feeder');
    expect(dl.payload).toMatchObject({ source: dl.ref, product: 'RDY01' });
    expect(dl.role).toBe('hermes');
    // التنزيل ما خلص: ما في قص
    expect(await count('cut')).toBe(0);
    await pool.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $1 WHERE id = $2", [DRIVE, dl.id]);
    expect((await feeder.run()).cut).toBe(1);
    await feeder.run();
    expect(await count('cut')).toBe(1);
    const cut = (await pool.query("SELECT * FROM job WHERE type = 'cut'")).rows[0];
    expect(cut.payload).toMatchObject({ source: dl.payload.source, product: 'RDY01', from_job: fid(dl.id), drive: DRIVE });
    // القص خلص بدون قطع: ما في تصنيف
    await pool.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $1 WHERE id = $2", [DRIVE, cut.id]);
    await feeder.run();
    expect(await count('classify_name')).toBe(0);
    // لما تظهر قطعة منه: تصنيف مرة وحدة لمنتجه
    const pid = (await pool.query("SELECT id FROM product WHERE code = 'RDY01'")).rows[0].id;
    await pool.query("INSERT INTO piece (product_id, type, source, drive_url, job_id, made_by) VALUES ($1, 'hook_related', 'real', 'https://drive.google.com/file/d/p1/view', $2, 'test')", [pid, cut.id]);
    expect((await feeder.run()).classify_name).toBe(1);
    await feeder.run();
    expect(await count('classify_name')).toBe(1);
    const cl = (await pool.query("SELECT * FROM job WHERE type = 'classify_name'")).rows[0];
    expect(cl.payload).toMatchObject({ product: 'RDY01', from_job: fid(cut.id) });
  });

  it('معرّفات الشغلات بحروف بس: ولا رقم شبيه بتلفون يمنع خطوة (مئة محاولة)، والمراجع ما بترفض', async () => {
    await reset();
    await on('feed.chain', 'feed.gap');
    await set('feed.chainBackDays', 1);
    await set('feed.scenarioPerRun', 50);
    await set('feed.musicPerRun', 50);
    await set('feed.openMax', 200);
    await set('feed.maxPerTick', 200);
    await set('feed.gapHours', 1);
    const pid = (await pool.query("SELECT id FROM product WHERE code = 'RDY01'")).rows[0].id;
    for (let i = 0; i < 60; i += 1) {
      await links.addLink({ url: `https://youtu.be/ID${String(i).padStart(8, '0')}`, productCode: 'RDY01' }, 'test').catch(() => {});
      const c = await jobs.put({ type: 'cut', ref: `L${i}`, payload: { source: `LX${i}`, product: 'RDY01' } }, 'test');
      await pool.query("UPDATE job SET status = 'done', finished_at = now() WHERE id = $1", [c.id]);
      await pool.query("INSERT INTO piece (product_id, type, source, drive_url, job_id, made_by) VALUES ($1, 'hook_related', 'real', $2, $3, 'test')", [pid, `https://drive.google.com/file/d/q${i}/view`, c.id]);
    }
    const r = await feeder.run();
    expect(r.refused ?? []).toEqual([]); // ولا شغلة انرفضت من اللوحة
    expect(r.skipped).toBe(0);
    expect(r.scenario).toBe(50);
    expect(r.music).toBe(50);
    expect(await count('classify_name')).toBe(1); // تصنيف واحد للمنتج حتى لو 60 قص خلصوا بنفس الحلقة
    await set('feed.scenarioPerRun', 2);
    await set('feed.musicPerRun', 1);
    await set('feed.openMax', 10);
    await set('feed.gapHours', 6);
  });

  it('رابط بلا منتج: بينزل، بس ما في قص (القطعة لازم إلها منتج)؛ والروابط القديمة برّا نافذة الأيام ما بتنلمس', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.chainBackDays', 1);
    await links.addLink({ url: 'https://youtu.be/BBBBBBBBBBB' }, 'test');
    await feeder.run();
    const dl = (await pool.query("SELECT * FROM job WHERE type = 'download'")).rows[0];
    expect(dl.payload.product).toBeUndefined();
    await pool.query("UPDATE job SET status = 'done', finished_at = now() WHERE id = $1", [dl.id]);
    await feeder.run();
    expect(await count('cut')).toBe(0);
    await pool.query('DELETE FROM job');
    await pool.query("UPDATE link SET created_at = now() - interval '10 days'");
    await feeder.run();
    expect(await count('download')).toBe(0);
  });

  it('رابط معرّفه رقم طويل (تيكتوك) بينحط بلا url بس بكود الرابط، ولا بينكسر', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.chainBackDays', 1);
    await links.addLink({ url: 'https://www.tiktok.com/@someone/video/7123456789012345678', productCode: 'RDY01' }, 'test');
    expect((await feeder.run()).download).toBe(1);
    const dl = (await pool.query("SELECT * FROM job WHERE type = 'download'")).rows[0];
    expect(dl.payload.url).toBeUndefined();
    expect(dl.payload.source).toBe(dl.ref);
  });

  it('سقف المرة الوحدة feed.maxPerTick واللوحة الممتلئة بيوقفوا الحلقة، والباقي بالحلقة الجاية', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.chainBackDays', 1);
    await set('feed.maxPerTick', 2);
    for (const id of ['CCCCCCCCCC1', 'CCCCCCCCCC2', 'CCCCCCCCCC3']) await links.addLink({ url: `https://youtu.be/${id}`, productCode: 'RDY01' }, 'test');
    expect((await feeder.run()).download).toBe(2);
    expect((await feeder.run()).download).toBe(1);
    await set('feed.maxPerTick', 20);
  });

  it('سقف التنزيلات المفتوحة feed.downloadsMax: فوقه ما بتضيف تنزيل (حماية من فيض الروابط)', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.chainBackDays', 1);
    await set('feed.downloadsMax', 2);
    for (const id of ['DDDDDDDDDD1', 'DDDDDDDDDD2', 'DDDDDDDDDD3', 'DDDDDDDDDD4']) await links.addLink({ url: `https://youtu.be/${id}`, productCode: 'RDY01' }, 'test');
    expect((await feeder.run()).download).toBe(2);
    expect((await feeder.run()).download ?? 0).toBe(0);
    expect(await count('download')).toBe(2);
    await set('feed.downloadsMax', 30);
  });

  it('الناقص: سيناريو وموسيقى لمنتج ناقص (الفعّال بس)، بأعداد الإعدادات، بمرجع يبدأ بكود المنتج، وبلا زيادة عن السقف أو قبل المدة', async () => {
    await reset();
    await on('feed.gap');
    await set('feed.scenarioPerRun', 2);
    await set('feed.musicPerRun', 1);
    await set('feed.openMax', 3);
    await set('feed.gapHours', 6);
    const r = await feeder.run();
    expect(r).toMatchObject({ scenario: 2, music: 1 });
    const rows = (await pool.query("SELECT type, ref, payload FROM job WHERE type IN ('scenario', 'music') ORDER BY type")).rows;
    expect(rows.every((x) => x.ref.startsWith('RDY01-') && x.payload.product === 'RDY01')).toBe(true);
    expect(rows.some((x) => x.ref.startsWith('OFF02'))).toBe(false); // منتج موقوف ما بنخدمه
    await feeder.run(); // قبل المدة: ما بيزيد
    expect(await count('scenario')).toBe(2);
    clock.t = new Date(clock.t.getTime() + 7 * 3600000);
    await feeder.run(); // بعد المدة: بيكمّل لحد السقف المفتوح (3)
    expect(await count('scenario')).toBe(3);
    expect(await count('music')).toBe(2);
    clock.t = new Date(clock.t.getTime() + 7 * 3600000);
    await feeder.run();
    expect(await count('scenario')).toBe(3); // وصلنا السقف
  });

  it('الإنذار: منتج ناقص بلا شغلة من المدة ← سطر واحد مرة وحدة؛ وبيتصفّر لما تظهر شغلة وبيرجع يندّر بعدها', async () => {
    await reset();
    await on('feed.alarm');
    await set('feed.alarmMinutes', 30);
    await feeder.run();
    expect(sent.length).toBe(0); // لسا ما مرّت المدة
    clock.t = new Date(clock.t.getTime() + 31 * 60000);
    const r = await feeder.run();
    expect(r.alarmed).toEqual(['RDY01']);
    expect(sent.length).toBe(1);
    expect(sent[0]).toContain('RDY01');
    clock.t = new Date(clock.t.getTime() + 60 * 60000);
    await feeder.run();
    expect(sent.length).toBe(1); // نفس الحلقة: ما بيعيد
    await jobs.put({ type: 'scenario', ref: 'RDY01-SC-manual', payload: { product: 'RDY01' } }, 'test');
    await feeder.run();
    expect((await pool.query('SELECT count(*)::int AS n FROM feed_state')).rows[0].n).toBe(0); // انصفّر
    await pool.query('DELETE FROM job');
    await feeder.run();
    clock.t = new Date(clock.t.getTime() + 31 * 60000);
    await feeder.run();
    expect(sent.length).toBe(2); // حلقة جديدة
  });

  it('الإنذار ما بينذر بالسكوت المقصود بين دفعتين (feed.gapHours)، وإطفاؤه بيمسح حالته', async () => {
    await reset();
    await on('feed.gap', 'feed.alarm');
    await set('feed.alarmMinutes', 30);
    await set('feed.gapHours', 6);
    await feeder.run(); // بتحط دفعة
    await pool.query("UPDATE job SET status = 'canceled'"); // الدفعة خلصت: اللوحة فاضية
    clock.t = new Date(clock.t.getTime() + 40 * 60000);
    await feeder.run();
    clock.t = new Date(clock.t.getTime() + 40 * 60000);
    await feeder.run();
    expect(sent.length).toBe(0);
    await on('feed.alarm');
    await feeder.run();
    expect((await pool.query('SELECT count(*)::int AS n FROM feed_state')).rows[0].n).toBe(1);
    await on('feed.gap');
    await feeder.run();
    expect((await pool.query('SELECT count(*)::int AS n FROM feed_state')).rows[0].n).toBe(0); // الإنذار مطفي: انمسحت
    await on();
  });

  it('الحلقة الأوتوماتيك بتحترم feed.tickMinutes، والمسارات جلسة أحمد بس', async () => {
    await reset();
    await on('feed.chain');
    await set('feed.tickMinutes', 5);
    clock.t = new Date(clock.t.getTime() + 86400000);
    await feeder.auto();
    clock.t = new Date(clock.t.getTime() + 60000);
    expect(await feeder.auto()).toBeNull(); // لسا ما مرّت 5 دقايق
    clock.t = new Date(clock.t.getTime() + 5 * 60000);
    expect(await feeder.auto()).not.toBeNull();
    expect((await jr('GET', '/api/feed/status')).body).toMatchObject({ switches: { chain: 1, gap: 0, alarm: 0 } });
    expect((await jr('POST', '/api/feed/run', {})).status).toBe(200);
    expect((await jr('GET', '/api/feed/run')).status).toBe(405);
    const tok = (await jr('POST', '/api/tokens', { name: 'reader', scopes: ['jobs:put', 'pieces:read'] })).body.token;
    expect((await jr('GET', '/api/feed/status', undefined, tok)).status).toBe(403);
    expect((await fetch(base + '/api/feed/status')).status).toBe(401);
    await on();
  });

  it('مفتاح ميوز: روابط بس (links:write) من الإعدادات، ويشتغل مرة وحدة، وما بيشوف اللوحة', async () => {
    const keys = (await jr('GET', '/api/jobs/keys')).body.keys;
    const m = keys.find((k) => k.role === 'muse');
    expect(m).toMatchObject({ label: expect.any(String), key: null });
    const made = await jr('POST', '/api/jobs/keys', { role: 'muse' });
    expect(made.status).toBe(201);
    expect((await jr('POST', '/api/jobs/keys', { role: 'muse' })).status).toBe(409);
    const tok = made.body.token;
    expect((await jr('POST', '/api/links', { url: 'https://youtu.be/MMMMMMMMMMM' }, tok)).status).toBe(201);
    expect((await jr('POST', '/api/links', { url: 'https://youtu.be/MMMMMMMMMMM' }, tok)).status).toBe(409); // القفل الأصلي: مكرر
    expect((await jr('GET', '/api/jobs', undefined, tok)).status).toBe(403);
    const test = (await jr('POST', '/api/jobs/keys/test', { role: 'muse' })).body;
    expect(test).toMatchObject({ ok: true, tools: [], keyActive: true });
  });

  it('مسارات الجلسة الجديدة ما بتقبل طلب من موقع غريب (CSRF): 400', async () => {
    const id = '11111111-1111-1111-1111-111111111111';
    for (const path of ['/api/mcp', '/api/jobs/take', `/api/jobs/${id}/finish`, '/api/feed/run']) {
      const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }, body: '{}' });
      expect(r.status, path).toBe(400);
    }
  });

  it('تكافؤ الجلسة: أحمد بياخد وبيخلّص شغلة بالدور الصريح من REST و MCP، والفاعل بيتسجّل جلسة', async () => {
    await reset();
    await jobs.put({ type: 'download', ref: 'L1' }, 'test');
    await jobs.put({ type: 'clip_check', ref: 'V1', payload: { product: 'RDY01' } }, 'test');
    expect((await jr('POST', '/api/jobs/take', {})).status).toBe(422); // الدور لازم صريح
    const t = await jr('POST', '/api/jobs/take', { role: 'hermes' });
    expect(t.status).toBe(200);
    expect(t.body.job.type).toBe('download');
    const id = t.body.job.id;
    expect((await jr('POST', `/api/jobs/${id}/heartbeat`, { progress: 'نص' })).status).toBe(200);
    expect((await jr('POST', `/api/jobs/${id}/finish`, { driveUrl: DRIVE, result: 'تم' })).status).toBe(200);
    const row = (await pool.query('SELECT taken_by, status FROM job WHERE id = $1', [id])).rows[0];
    expect(row).toMatchObject({ taken_by: EMAIL, status: 'done' });
    const ev = (await pool.query("SELECT actor FROM events WHERE verb = 'job.take' ORDER BY id DESC LIMIT 1")).rows[0];
    expect(ev.actor).toBe(EMAIL);
    // MCP بالجلسة: الأدوات مرئية، والدور صريح
    const rpc = async (method, params) => (await fetch(base + '/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: base }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
    const names = (await rpc('tools/list')).result.tools.map((x) => x.name);
    expect(names).toEqual(expect.arrayContaining(['take_work', 'finish_work', 'check_scenario', 'put_work']));
    const noRole = await rpc('tools/call', { name: 'take_work', arguments: {} });
    expect(noRole.result.isError).toBe(true);
    const claude = JSON.parse((await rpc('tools/call', { name: 'take_work', arguments: { role: 'claude' } })).result.content[0].text);
    expect(claude.type).toBe('clip_check');
    // الجلسة ما بتكمّل شغلة أخدها غيرها
    await jobs.put({ type: 'download', ref: 'L2' }, 'test');
    const other = await jobs.take({ role: 'hermes' }, 'token:hermes');
    expect((await jr('POST', `/api/jobs/${other.id}/finish`, { driveUrl: DRIVE, result: 'x' })).status).toBe(409); // not_yours
  });
});
