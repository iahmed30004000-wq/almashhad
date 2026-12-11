// خادم الدخول والقاعدة. بدون TEST_DATABASE_URL بتنتخطّى اختبارات القاعدة (الـCI بيشغّلها على قاعدة حقيقية).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
const SECRET = 'x'.repeat(40);
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';

describe('config', () => {
  it('بدون قاعدة ولا سر: مفتوح بالتطوير، ممنوع بالإنتاج إلا بـALLOW_OPEN', () => {
    expect(loadConfig({})).toBeNull();
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow();
    expect(loadConfig({ NODE_ENV: 'production', ALLOW_OPEN: '1' })).toBeNull();
  });
  it('سر قصير أو قاعدة ناقصة أو رقم برّا المدى: خطأ', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x', AUTH_SECRET: 'short' })).toThrow();
    expect(() => loadConfig({ AUTH_SECRET: SECRET })).toThrow();
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x', AUTH_SECRET: SECRET, BCRYPT_COST: '99' })).toThrow();
  });
  it('القيم الافتراضية والكوكي الآمنة بالإنتاج', () => {
    const c = loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', AUTH_SECRET: SECRET });
    expect(c).toMatchObject({ secureCookie: true, trustProxy: false });
    expect(loadConfig({ DATABASE_URL: 'postgres://x', AUTH_SECRET: SECRET }).secureCookie).toBe(false);
  });
});

if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI (اختبارات القاعدة ما بتنتخطّى)');

describe.skipIf(!DB)('قاعدة + دخول + خادم', () => {
  let pool, auth, server, base, dbmod, srvmod, config, settings;
  const cookieOf = (r) => (r.headers.get('set-cookie') ?? '').split(';')[0];
  const post = (path, body, cookie = '', extra = {}) =>
    fetch(base + path, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...extra }, body: JSON.stringify(body) });
  const login = (password = PASSWORD, email = EMAIL) => post('/api/login', { email, password });

  beforeAll(async () => {
    if (!/_test(\?|$)/.test(DB)) throw new Error('TEST_DATABASE_URL لازم تنتهي بـ _test (الاختبار بيمسح القاعدة)');
    const dist = await mkdtemp(join(tmpdir(), 'mashhad-dist-'));
    await mkdir(join(dist, 'assets'));
    await writeFile(join(dist, 'index.html'), '<canvas></canvas>');
    await writeFile(join(dist, 'assets', 'a.js'), '1');
    process.env.DIST_DIR = dist;
    dbmod = await import('../server/db.mjs');
    srvmod = await import('../server/server.mjs');
    const { createAuth } = await import('../server/auth.mjs');
    config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: SECRET, BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const { createSettings } = await import('../server/settings.mjs');
    const { createTokens } = await import('../server/tokens.mjs');
    settings = createSettings({ pool, ttlMs: 0 });
    await settings.set('auth.maxFailsPerIp', 3, 'test'); // حدود صغيرة للاختبار، من جدول الإعدادات (بدون نشر)
    await settings.set('auth.maxFailsPerEmail', 4, 'test');
    auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    server = srvmod.createApp({ auth, pool, settings, tokens: createTokens({ pool }) });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('الترحيلات بتنطبق مرّة وحدة والقيود شغّالة', async () => {
    expect(await dbmod.migrate(pool)).toEqual([]);
    const names = (await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name);
    expect(names[0]).toBe('001_users.sql');
    await expect(pool.query("INSERT INTO users (email, password_hash) VALUES ('A@B.C', 'x')")).rejects.toThrow(); // لازم حروف صغيرة
    await expect(pool.query("INSERT INTO users (email, password_hash, role) VALUES ('a@b.c', 'x', 'admin')")).rejects.toThrow();
  });

  it('المالك: كلمة سر قصيرة ممنوعة، ومستخدم ثاني ممنوع، وتغيير كلمة السر يرفع الجلسة', async () => {
    await expect(auth.setOwner(EMAIL, 'short')).rejects.toThrow();
    await expect(auth.setOwner('other@example.test', PASSWORD)).rejects.toThrow();
    const hash = (await pool.query('SELECT password_hash FROM users')).rows[0].password_hash;
    expect(hash).not.toContain(PASSWORD);
  });

  it('بدون جلسة: الصفحة بتحوّل للدخول، والملفات والـAPI 401، والدخول والصحة علنيين', async () => {
    const root = await fetch(base + '/', { redirect: 'manual' });
    expect([root.status, root.headers.get('location')]).toEqual([302, '/login']);
    expect((await fetch(base + '/assets/a.js')).status).toBe(401);
    expect((await fetch(base + '/api/me')).status).toBe(401);
    expect((await fetch(base + '/login')).status).toBe(200);
    expect((await fetch(base + '/login.js')).status).toBe(200);
    const h = await fetch(base + '/api/health');
    expect(h.status).toBe(200);
    expect(await h.json()).toMatchObject({ status: 'ok', db: 'up' });
  });

  it('الدخول: غلط وإيميل مجهول بنفس الجواب؛ الصح بيفتح الموقع بكوكي HttpOnly', async () => {
    const wrong = await login('wrong-password-123');
    const unknown = await login('wrong-password-123', 'nobody@example.test');
    expect([wrong.status, await wrong.text()]).toEqual([unknown.status, await unknown.text()]);
    expect(wrong.status).toBe(401);
    const ok = await login();
    expect(ok.status).toBe(200);
    const raw = ok.headers.get('set-cookie');
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
    const cookie = cookieOf(ok);
    expect((await fetch(base + '/', { headers: { cookie } })).status).toBe(200);
    expect((await fetch(base + '/assets/a.js', { headers: { cookie } })).status).toBe(200);
    expect(await (await fetch(base + '/api/me', { headers: { cookie } })).json()).toEqual({ email: EMAIL });
    expect((await fetch(base + '/login', { headers: { cookie }, redirect: 'manual' })).status).toBe(302);
  });

  it('كوكي مزوّرة أو منتهية أو لمستخدم موقوف: مرفوضة', async () => {
    const good = cookieOf(await login());
    expect((await fetch(base + '/api/me', { headers: { cookie: good.slice(0, -3) + 'abc' } })).status).toBe(401);
    expect((await fetch(base + '/api/me', { headers: { cookie: 'mashhad_session=garbage' } })).status).toBe(401);
    await pool.query('UPDATE users SET active = false');
    expect((await fetch(base + '/api/me', { headers: { cookie: good } })).status).toBe(401);
    expect((await login()).status).toBe(401);
    await pool.query('UPDATE users SET active = true');
    expect((await fetch(base + '/api/me', { headers: { cookie: good } })).status).toBe(200);
  });

  it('تغيير كلمة السر بيقفل الجلسات القديمة', async () => {
    const old = cookieOf(await login());
    await auth.setOwner(EMAIL, 'a brand new passphrase');
    expect((await fetch(base + '/api/me', { headers: { cookie: old } })).status).toBe(401);
    expect((await login()).status).toBe(401);
    expect((await login('a brand new passphrase')).status).toBe(200);
  });

  it('الخروج بيمسح الكوكي؛ وطلبات الكتابة لازم JSON ومن نفس العنوان', async () => {
    const mine = cookieOf(await login('a brand new passphrase'));
    const out = await post('/api/logout', {}, mine);
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0/);
    expect((await fetch(base + '/api/me', { headers: { cookie: mine } })).status).toBe(401); // حتى لو الكوكي انسرقت، الخروج بيبطّلها
    const form = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    expect(form.status).toBe(400);
    expect((await post('/api/login', { email: EMAIL, password: 'a brand new passphrase' }, '', { origin: 'https://evil.example' })).status).toBe(400);
    expect((await fetch(base + '/api/login')).status).toBe(405);
    const big = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a'.repeat(9000) }) });
    expect(big.status).toBe(413);
  });

  it('مسار ملفات مشفّر ما بيتخطّى الدخول (assets/%2F..%2Findex.html)', async () => {
    const r = await fetch(base + '/assets/%2F..%2Findex.html', { redirect: 'manual' });
    expect(r.status).toBe(302);
    const good = cookieOf(await login('a brand new passphrase'));
    await pool.query('UPDATE users SET active = false');
    expect((await fetch(base + '/assets/%2F..%2Findex.html', { headers: { cookie: good }, redirect: 'manual' })).status).toBe(302);
    await pool.query('UPDATE users SET active = true');
    expect((await fetch(base + '/assets/a.js', { headers: { cookie: good } })).status).toBe(200);
  });

  // خادم جديد بمحدّد محاولات جديد (المحدّد بالذاكرة ومشترك بين اختبارات الخادم الرئيسي)
  async function fresh(run) {
    const { createAuth } = await import('../server/auth.mjs');
    const srv = srvmod.createApp({ auth: createAuth({ pool, config, settings }), pool });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const b = `http://127.0.0.1:${srv.address().port}`;
    const attempt = (password) => fetch(b + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password }) });
    try {
      await run(attempt);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  }

  it('موجة محاولات متوازية ما بتفلت من الحد (بتنحجز قبل المقارنة)', async () => {
    await fresh(async (attempt) => {
      const codes = (await Promise.all(Array.from({ length: 20 }, () => attempt('wrong-parallel-pw-1')))).map((r) => r.status);
      expect(codes.filter((c) => c === 401).length).toBeLessThanOrEqual(3); // الحد للـIP = 3 بالاختبار
      expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(17);
    });
  });

  it('المحاولات الفاشلة الكتير بتتوقّف بـ429 حتى لو الكلمة صح', async () => {
    await fresh(async (attempt) => {
      const statuses = [];
      for (let i = 0; i < 5; i++) statuses.push((await attempt('nope-nope-nope-1')).status);
      expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
      expect(statuses[3]).toBe(429);
      expect((await attempt('a brand new passphrase')).status).toBe(429);
    });
  });

  it('أحد من برّا ما يقدر يقفل أحمد: حد الإيميل بيوقف بس العناوين اللي عندها فشل', async () => {
    const { createAuth } = await import('../server/auth.mjs');
    await settings.set('auth.maxFailsPerIp', 100, 'test');
    await settings.set('auth.maxFailsPerEmail', 3, 'test');
    const a = createAuth({ pool, config, settings });
    for (let i = 0; i < 3; i++) await a.login(EMAIL, 'bad-bad-bad-bad-1', '10.0.0.1'); // مهاجم
    expect((await a.login(EMAIL, 'bad-bad-bad-bad-1', '10.0.0.1')).status).toBe(429);
    expect((await a.login(EMAIL, 'a brand new passphrase', '10.0.0.2')).ok).toBe(true); // عنوان أحمد نظيف
    await settings.set('auth.maxFailsPerIp', 3, 'test');
    await settings.set('auth.maxFailsPerEmail', 4, 'test');
  });

  it('مدخلات غير منطقية: 401 بدون ما تنحسب أو تكلّف', async () => {
    const { createAuth } = await import('../server/auth.mjs');
    const a = createAuth({ pool, config, settings });
    for (const [e, p] of [[`${'a'.repeat(300)}@x.test`, 'x'.repeat(20)], [EMAIL, 'x'.repeat(100)], [EMAIL, ''], [null, 'pw'], [EMAIL, 5]]) {
      expect((await a.login(e, p, '10.0.0.9')).status).toBe(401);
    }
    await expect(a.setOwner(EMAIL, 'ا'.repeat(40))).rejects.toThrow(); // أكتر من 72 بايت
  });

  it('الصحة: 503 لما القاعدة واقعة، ومن غير قاعدة off', async () => {
    const bad = srvmod.createApp({ pool: dbmod.createPool('postgres://nobody:x@127.0.0.1:1/none') });
    await new Promise((r) => bad.listen(0, '127.0.0.1', r));
    const r = await fetch(`http://127.0.0.1:${bad.address().port}/api/health`);
    expect([r.status, (await r.json()).db]).toEqual([503, 'down']);
    const open = srvmod.createApp();
    await new Promise((r2) => open.listen(0, '127.0.0.1', r2));
    const o = await fetch(`http://127.0.0.1:${open.address().port}/api/health`);
    expect([o.status, (await o.json()).db]).toEqual([200, 'off']);
    expect((await fetch(`http://127.0.0.1:${open.address().port}/`)).status).toBe(200);
    await new Promise((r2) => bad.close(r2));
    await new Promise((r2) => open.close(r2));
  });
});
