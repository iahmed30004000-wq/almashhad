// المرحلة 7: سحب نتائج الإعلانات من باب الميديا باير. نداء حقيقي ما في: كله ببديل (get) محقون.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { cleanRow, isPublicIp, safeLookup, windows } from '../server/adsync.mjs';

describe('أدوات السحب (بدون قاعدة)', () => {
  it('عناوين عامة بس: الداخلية والخاصة والمعزولة مرفوضة', () => {
    for (const ip of ['::ffff:7f00:1', '::ffff:a00:1', '::7f00:1', '0:0:0:0:0:0:0:1', '2002:7f00:1::', 'fec0::1', '100::1', '192.88.99.1', '127.0.0.1', '10.0.0.5', '172.16.1.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.1.1.1', 'not-an-ip']) expect(isPublicIp(ip), ip).toBe(false);
    for (const ip of ['8.8.8.8', '104.21.4.5', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) expect(isPublicIp(ip), ip).toBe(true);
  });
  it('الاتصال نفسه بيرفض اسم بيحل لعنوان داخلي (فحص وقت الاتصال)', async () => {
    const e = await new Promise((r) => safeLookup('localhost', {}, (er) => r(er)));
    expect(e?.code).toBe('mediabuyer_private_address');
  });
  it('النطاقات: كل نداء ≤31 يوم وبدون ثغرات', () => {
    expect(windows('2026-01-01', '2026-01-01')).toEqual([['2026-01-01', '2026-01-01']]);
    expect(windows('2026-01-01', '2026-02-01')).toEqual([['2026-01-01', '2026-01-31'], ['2026-02-01', '2026-02-01']]);
    const w = windows('2026-01-01', '2026-04-10');
    expect(w[0][0]).toBe('2026-01-01');
    expect(w.at(-1)[1]).toBe('2026-04-10');
    for (let i = 1; i < w.length; i++) expect(Date.parse(w[i][0]) - Date.parse(w[i - 1][1])).toBe(86_400_000);
  });
  it('تنظيف الصف: أرقام غلط أو متناقضة أو برا النطاق ما بتدخل', () => {
    const ok = { ad_name: ' JO|P1|page|video|VP1 ', date: '2026-05-02', spend: 10.456, orders: 5, delivered: 3, collected: 2, engagement: 0.1234 };
    expect(cleanRow(ok, '2026-05-01', '2026-05-31')).toMatchObject({ name: 'JO|P1|page|video|VP1', day: '2026-05-02', spend: 10.46, orders: 5, delivered: 3, collected: 2, engagement: 0.1234 });
    const r = (over) => cleanRow({ ...ok, ...over }, '2026-05-01', '2026-05-31').reason;
    expect(r({ ad_name: '' })).toBe('bad_name');
    expect(r({ ad_name: 'x'.repeat(301) })).toBe('bad_name');
    expect(r({ date: '2026-02-30' })).toBe('bad_date');
    for (const d of ['2026-13-45', '2026-00-10', '2026-05-00', '2026-5-2', 'x']) expect(r({ date: d }), d).toBe('bad_date'); // ما لازم ترمي: الصف بيترفض لحاله
    expect(r({ date: '2026-06-01' })).toBe('out_of_window');
    expect(r({ spend: -1 })).toBe('bad_spend');
    expect(r({ spend: '10' })).toBe('bad_spend');
    expect(r({ spend: null })).toBe('bad_spend');
    expect(r({ orders: 2.5 })).toBe('bad_count');
    expect(r({ delivered: 9 })).toBe('inconsistent');
    expect(r({ collected: 4 })).toBe('inconsistent');
    expect(r({ engagement: 2 })).toBe('bad_engagement');
    expect(cleanRow({ ...ok, engagement: null }, '2026-05-01', '2026-05-31').engagement).toBeNull();
  });
});

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const SECRET = 'z'.repeat(40);

describe.skipIf(!DB)('سحب نتائج الإعلانات (قاعدة)', () => {
  let pool, server, base, cookie, adsync, vault, nowMs;
  const calls = [];
  let answer = () => ({ status: 200, text: JSON.stringify({ rows: [] }) });
  const get = async (url, headers) => {
    calls.push({ url: String(url), headers });
    return answer(url);
  };
  const j = async (method, path, { body, token } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const wait = async (id) => {
    for (let i = 0; i < 100; i++) {
      const r = (await pool.query('SELECT * FROM sync_run WHERE id = $1', [id])).rows[0];
      if (r.state !== 'running') return r;
      await new Promise((x) => setTimeout(x, 20));
    }
    throw new Error('timeout');
  };
  const row = (name, date, o = {}) => ({ ad_name: name, date, spend: 12.5, orders: 4, delivered: 3, collected: 2, delivery_rate: 0.75, cost_per_delivered: 4.1667, engagement: 0.12, ...o });
  const sum = (r) => r.stored + r.updated + r.unchanged + r.refused;
  const go = async (days = 14) => {
    const r = await j('POST', '/api/sync/run', { body: { days } });
    expect(r.status).toBe(202);
    return wait(r.body.id);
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
    const { createVault } = await import('../server/vault.mjs');
    const { createAdSync } = await import('../server/adsync.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: SECRET, BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    vault = createVault({ pool, secret: SECRET });
    nowMs = Date.parse('2026-05-20T10:00:00Z');
    adsync = createAdSync({ pool, vault, settings, get, now: () => nowMs });
    server = srvmod.createApp({ auth, pool, settings, tokens: createTokens({ pool }), vault, adsync });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('بلا مفاتيح: السحبة بتفشل بسبب واضح وما في أي نداء', async () => {
    const r = await go();
    expect(r.state).toBe('failed');
    expect(r.error).toBe('mediabuyer_key_missing');
    expect(calls.length).toBe(0);
  });

  it('سحبة كاملة: الحساب بيسكّر، التوكن بالترويسة بس، والنطاق ≤31 يوم', async () => {
    await vault.set('mediabuyer.baseUrl', 'https://mb.example.com/', 'test');
    await vault.set('mediabuyer.token', 'tok_abcdefghijklmnop', 'test');
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('VP100', 'h1')");
    const vid = (await pool.query("SELECT id FROM video WHERE code = 'VP100'")).rows[0].id;
    await pool.query("INSERT INTO video_ad (ad_id, video_id, ad_name, row_hash) VALUES ('ad_77', $1, 'JO|P2|pageX|video|OLDNAME', 'h')", [vid]);
    answer = () => ({
      status: 200,
      text: JSON.stringify({ rows: [
        row('JO|P1|pg|video|VP100', '2026-05-18'), // بالكود (الخانة الخامسة)
        row('JO|P1|pg|video|VP100', '2026-05-19', { spend: 20 }),
        row('JO|P2|pageX|video|OLDNAME', '2026-05-19'), // بجدول video_ad
        row('JO|P3|pg|video|VP999', '2026-05-19'), // بلا فيديو
        row('JO|P3|pg|video|VP999', '2026-05-19'), // مكرر
        row('JO|P3|pg|video|VP998', '2026-05-19', { delivered: 9 }), // متناقض
        row('JO|P3|pg|video|VP997', '2026-01-01'), // برا النطاق
      ] }),
    });
    const r = await go();
    expect(r.state).toBe('done');
    expect(r.error).toBeNull();
    expect({ in: r.rows_in, stored: r.stored, refused: r.refused }).toEqual({ in: 7, stored: 4, refused: 3 });
    expect(sum(r)).toBe(r.rows_in);
    expect(r.linked).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://mb.example.com/api/vidpattern/ad-performance?since=2026-05-07&until=2026-05-20');
    expect(calls[0].headers.authorization).toBe('Bearer tok_abcdefghijklmnop');
    expect(calls[0].url).not.toMatch(/tok_/);
    const reasons = (await pool.query('SELECT reason FROM sync_refusal WHERE run_id = $1 ORDER BY row_no', [r.id])).rows.map((x) => x.reason);
    expect(reasons).toEqual(['duplicate', 'inconsistent', 'out_of_window']);
    const t = await j('GET', '/api/sync/video/VP100');
    expect(t.body).toMatchObject({ code: 'VP100', days: 3, orders: 12, delivered: 9, collected: 6, spend: 45 });
    const un = await j('GET', '/api/sync/unlinked');
    expect(un.body.ads.map((a) => a.adName)).toEqual(['JO|P3|pg|video|VP999']);
  });

  it('سحبة ثانية بنفس الأرقام: ما تغيّر، وتغيّر رقم = تعدّل، وفيديو بينضاف بعدين بينربط الإعلان القديم', async () => {
    answer = () => ({ status: 200, text: JSON.stringify({ rows: [row('JO|P1|pg|video|VP100', '2026-05-18'), row('JO|P1|pg|video|VP100', '2026-05-19', { spend: 25, delivered: 4 }), row('JO|P3|pg|video|VP999', '2026-05-19')] }) });
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('VP999', 'h9')");
    const r = await go();
    expect(r.state).toBe('done');
    expect({ stored: r.stored, updated: r.updated, unchanged: r.unchanged, refused: r.refused }).toEqual({ stored: 0, updated: 1, unchanged: 2, refused: 0 });
    expect(r.linked).toBe(1);
    expect((await j('GET', '/api/sync/unlinked')).body.ads).toEqual([]);
    expect((await j('GET', '/api/sync/video/VP100')).body).toMatchObject({ spend: 45 + 5, delivered: 10 });
    expect((await j('GET', '/api/sync/video/VP999')).body.days).toBe(1);
    expect((await j('GET', '/api/sync/video/NOPE')).status).toBe(404);
  });

  it('اسم إعلان لفيديوهين مختلفين بجدول video_ad: ما بنخمّن، بيبقى بلا ربط', async () => {
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('VPA', 'a'), ('VPB', 'b')");
    const [a, b] = (await pool.query("SELECT id FROM video WHERE code IN ('VPA','VPB') ORDER BY code")).rows;
    await pool.query("INSERT INTO video_ad (ad_id, video_id, ad_name, row_hash) VALUES ('ad_a1', $1, 'AMBIG|name', 'x'), ('ad_b1', $2, 'AMBIG|name', 'y')", [a.id, b.id]);
    answer = () => ({ status: 200, text: JSON.stringify({ rows: [row('AMBIG|name', '2026-05-19')] }) });
    const r = await go();
    expect(r.stored).toBe(1);
    expect((await j('GET', '/api/sync/unlinked')).body.ads.map((x) => x.adName)).toEqual(['AMBIG|name']);
  });

  it('أعطال الباب: رفض التوكن، خطأ خادم، رد تالف، حجم زائد، صف تالف، انقطاع. كلها failed بسبب بدون تسريب', async () => {
    const run = async (a, code) => {
      answer = a;
      const r = await go();
      expect(r.state).toBe('failed');
      expect(r.error).toBe(code);
      return r;
    };
    await run(() => ({ status: 403, text: '{}' }), 'mediabuyer_denied');
    await run(() => ({ status: 500, text: 'boom tok_abcdefghijklmnop' }), 'mediabuyer_error');
    await run(() => ({ status: 200, text: '<html>' }), 'mediabuyer_bad_answer');
    await run(() => ({ status: 200, text: JSON.stringify({ rows: 'x' }) }), 'mediabuyer_bad_answer');
    await run(() => { throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); }, 'mediabuyer_unreachable');
    await run(() => { throw Object.assign(new Error('x'), { code: 'mediabuyer_private_address' }); }, 'mediabuyer_private_address');
    const all = JSON.stringify((await pool.query('SELECT * FROM sync_run')).rows) + JSON.stringify((await j('GET', '/api/sync/runs')).body);
    expect(all).not.toMatch(/tok_abcdef|boom/);
  });

  it('سحبة واحدة بالمرة، وأيام غلط مرفوضة، والتوكنات والمتصفح بلا جلسة ممنوعين', async () => {
    answer = () => new Promise(() => {}); // معلّق
    const first = await j('POST', '/api/sync/run', { body: {} });
    expect(first.status).toBe(202);
    expect((await j('POST', '/api/sync/run', { body: {} })).status).toBe(409);
    await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE id = $1", [first.body.id]);
    for (const days of [0, 1.5, -3, '5']) expect((await j('POST', '/api/sync/run', { body: { days } })).status, String(days)).toBe(400);
    expect((await j('POST', '/api/sync/run', { body: { days: 9999 } })).status).toBe(400);
    const { createTokens } = await import('../server/tokens.mjs');
    const t = await createTokens({ pool }).create({ name: 'sync-probe', scopes: ['catalog:read', 'catalog:write', 'settings:read', 'settings:write'] }, EMAIL);
    const tok = t.token ?? t.body?.token;
    expect(tok).toBeTruthy();
    for (const [m, p] of [['GET', '/api/sync/runs'], ['GET', '/api/sync/unlinked'], ['POST', '/api/sync/run'], ['GET', '/api/sync/video/VP100']]) expect((await j(m, p, { token: tok, body: m === 'POST' ? {} : undefined })).status, `${m} ${p}`).toBe(403);
    expect((await j('PUT', '/api/settings/sync.lookbackDays', { token: tok, body: { value: 180 } })).status).toBe(403); // إعداد جلسة أحمد بس
    const anon = await fetch(base + '/api/sync/runs');
    expect(anon.status).toBe(401);
  });

  it('قيد القاعدة: سحبة منتهية لازم حسابها يسكّر، وسطر ad_day تالف مرفوض', async () => {
    await expect(pool.query("INSERT INTO sync_run (started_by, state, from_day, to_day, rows_in, stored) VALUES ('t', 'done', '2026-05-01', '2026-05-02', 3, 1)")).rejects.toThrow();
    await expect(pool.query("INSERT INTO ad_day (ad_name, day, spend, orders, delivered, collected, row_hash) VALUES ('z', '2026-05-01', 1, 1, 2, 0, 'h')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO ad_day (ad_name, day, spend, orders, delivered, collected, row_hash) VALUES ('z', '2026-05-01', -1, 1, 1, 0, 'h')")).rejects.toThrow();
  });

  it('أكتر من نافذة (60 يوم = نداءين)، وفشل النافذة الثانية: الحساب صادق والسحبة failed', async () => {
    await pool.query("DELETE FROM ad_day; UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    calls.length = 0;
    let n = 0;
    answer = (url) => {
      n++;
      if (n === 2) return { status: 500, text: 'x' };
      const since = new URL(url).searchParams.get('since');
      return { status: 200, text: JSON.stringify({ rows: [row('W|P|pg|video|VPW', since), row('W|P|pg|video|VPW', '2099-01-01')] }) };
    };
    const r = await go(60);
    expect(calls.map((c) => new URL(c.url).searchParams.get('since') + '→' + new URL(c.url).searchParams.get('until'))).toEqual(['2026-03-22→2026-04-21', '2026-04-22→2026-05-20']);
    expect(r.state).toBe('failed');
    expect(r.error).toBe('mediabuyer_error');
    expect({ stored: r.stored, refused: r.refused, rows_in: r.rows_in }).toEqual({ stored: 1, refused: 1, rows_in: 2 }); // اللي انحسم بس
    expect((await pool.query('SELECT count(*)::int AS n FROM ad_day')).rows[0].n).toBe(1);
  });

  it('التقليم: 35 سحبة بمرفوضات: ما بيفشل بالمفتاح الأجنبي وبيبقى 30', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    answer = () => ({ status: 200, text: JSON.stringify({ rows: [row('PR|P|pg|video|VPR', '2026-05-19', { delivered: 99 })] }) }); // كل سحبة فيها مرفوض
    for (let i = 0; i < 35; i++) await go(1);
    expect((await pool.query('SELECT count(*)::int AS n FROM sync_run')).rows[0].n).toBe(30);
    expect((await pool.query('SELECT count(*)::int AS n FROM sync_refusal r LEFT JOIN sync_run s ON s.id = r.run_id WHERE s.id IS NULL')).rows[0].n).toBe(0);
  });

  it('الربط ثابت بعد أول مرة (موثّق): إعلان انربط ما بينتقل لو تغيّر video_ad', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('STB', 's')");
    answer = () => ({ status: 200, text: JSON.stringify({ rows: [row('S|P|pg|video|STB', '2026-05-19')] }) });
    await go(2);
    const before = (await pool.query("SELECT video_id FROM ad_day WHERE ad_name = 'S|P|pg|video|STB'")).rows[0].video_id;
    expect(before).toBeTruthy();
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('OTHER', 'o')");
    const other = (await pool.query("SELECT id FROM video WHERE code = 'OTHER'")).rows[0].id;
    await pool.query("INSERT INTO video_ad (ad_id, video_id, ad_name, row_hash) VALUES ('ad_stb', $1, 'S|P|pg|video|STB', 'z')", [other]);
    await go(2);
    expect((await pool.query("SELECT video_id FROM ad_day WHERE ad_name = 'S|P|pg|video|STB'")).rows[0].video_id).toBe(before);
  });

  it('recover(): سحبة كانت شغّالة وقت الإيقاف بتنعلّم فاشلة', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now() WHERE state = 'running'");
    await pool.query("INSERT INTO sync_run (started_by, from_day, to_day) VALUES ('t', '2026-05-01', '2026-05-02')");
    await adsync.recover();
    expect((await pool.query("SELECT count(*)::int AS n FROM sync_run WHERE state = 'running'")).rows[0].n).toBe(0);
  });
});
