// المرحلة 4: صلاحيات التوكنات، الإعدادات بدون نشر، وسجل الأحداث. بدون TEST_DATABASE_URL بتنتخطّى (الـCI بيشغّلها).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';

describe.skipIf(!DB)('إعدادات + توكنات + أحداث', () => {
  let pool, server, base, cookie;
  const j = async (method, path, { body, token, cookie: ck, headers = {} } = {}) => {
    const r = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(ck ? { cookie: ck } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
  };
  const eventsCount = async () => Number((await pool.query('SELECT count(*) FROM events')).rows[0].count);
  const mint = async (name, scopes) => (await j('POST', '/api/tokens', { body: { name, scopes }, cookie })).body;

  beforeAll(async () => {
    if (!/_test(\?|$)/.test(DB)) throw new Error('TEST_DATABASE_URL لازم تنتهي بـ _test');
    const dist = await mkdtemp(join(tmpdir(), 'mashhad-dist-'));
    await writeFile(join(dist, 'index.html'), '<canvas></canvas>');
    process.env.DIST_DIR = dist;
    const dbmod = await import('../server/db.mjs');
    const srvmod = await import('../server/server.mjs');
    const { createAuth } = await import('../server/auth.mjs');
    const { createSettings, DEFS } = await import('../server/settings.mjs');
    const { createTokens } = await import('../server/tokens.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'y'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    // إعداد تجريبي مش أمني (قابل للكتابة بتوكن) بجانب إعدادات الأمان (جلسة بس)
    const settings = createSettings({ pool, ttlMs: 1000, defs: [...DEFS, { key: 'test.value', def: 5, min: 1, max: 100 }] }); // مخزّنة، والكتابة بتبطّلها: بيثبت إن التغيير فوري بدون نشر
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    server = srvmod.createApp({ auth, pool, settings, tokens: createTokens({ pool }) });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('بدون هوية: 401 على الإعدادات والأحداث والتوكنات', async () => {
    for (const p of ['/api/settings', '/api/events', '/api/tokens']) expect((await j('GET', p)).status).toBe(401);
    expect((await j('GET', '/api/settings', { token: `msh_${'x'.repeat(40)}` })).status).toBe(401);
    expect((await j('GET', '/api/settings', { token: 'garbage' })).status).toBe(401);
  });

  it('توكن بدون الصلاحية مرفوض (403) والقيمة ما تتغيّر ولا ينكتب حدث', async () => {
    const t = await mint('reader', ['settings:read']);
    expect(t.token).toMatch(/^msh_/);
    const before = await eventsCount();
    const put = await j('PUT', '/api/settings/test.value', { body: { value: 99 }, token: t.token });
    expect(put.status).toBe(403);
    expect((await j('GET', '/api/events', { token: t.token })).status).toBe(403); // ما عنده events:read
    expect((await j('GET', '/api/tokens', { token: t.token })).status).toBe(403); // التوكنات للجلسة بس
    expect((await j('POST', '/api/tokens', { body: { name: 'sneaky', scopes: ['settings:write'] }, token: t.token })).status).toBe(403);
    expect(await eventsCount()).toBe(before);
    const list = await j('GET', '/api/settings', { token: t.token }); // وبصلاحيته بيقرا
    expect(list.status).toBe(200);
    expect(list.body.settings.find((s) => s.key === 'test.value').value).toBe(5);
  });

  it('توكن بصلاحية الكتابة بيغيّر، وكل كتابة حدث فيه مين وشو', async () => {
    const t = await mint('writer', ['settings:write', 'events:read']);
    const before = await eventsCount();
    expect((await j('PUT', '/api/settings/test.value', { body: { value: 20 }, token: t.token })).status).toBe(200);
    expect(await eventsCount()).toBe(before + 1);
    const ev = (await j('GET', '/api/events?limit=1', { token: t.token })).body.events[0];
    expect(ev.actor).toMatch(/^token:writer#[0-9a-f]{8}$/);
    expect(ev).toMatchObject({ verb: 'setting.update', entityId: 'test.value', summary: '5 → 20' });
    // نفس القيمة: ما في كتابة ولا حدث جديد (السجل ما بينملّى)
    expect((await j('PUT', '/api/settings/test.value', { body: { value: 20 }, token: t.token })).status).toBe(200);
    expect(await eventsCount()).toBe(before + 1);
  });

  it('إعدادات الأمان (auth.*) من جلسة أحمد بس: توكن بصلاحية الكتابة مرفوض والمدى ضيّق', async () => {
    const t = await mint('writer2', ['settings:write']);
    const before = await eventsCount();
    for (const k of ['auth.maxFailsPerIp', 'auth.maxFailsPerEmail', 'auth.windowMinutes', 'auth.sessionDays']) {
      expect((await j('PUT', `/api/settings/${k}`, { body: { value: 5 }, token: t.token })).status).toBe(403);
    }
    expect(await eventsCount()).toBe(before);
    // حتى الجلسة ما بتقدر تعطّل الحماية ولا تقفل نفسها بخطأ كتابة
    expect((await j('PUT', '/api/settings/auth.maxFailsPerIp', { body: { value: 1 }, cookie })).status).toBe(422);
    expect((await j('PUT', '/api/settings/auth.maxFailsPerIp', { body: { value: 100000 }, cookie })).status).toBe(422);
    expect((await j('PUT', '/api/settings/auth.windowMinutes', { body: { value: 1440 }, cookie })).status).toBe(422);
  });

  it('قيمة أو مفتاح غلط: رفض والجدول ما بيتغيّر', async () => {
    const t = await mint('checker', ['settings:write', 'settings:read']);
    for (const v of [0, 99999, 1.5, '5', null]) expect((await j('PUT', '/api/settings/test.value', { body: { value: v }, token: t.token })).status).toBe(422);
    expect((await j('PUT', '/api/settings/nope.nothing', { body: { value: 5 }, token: t.token })).status).toBe(404);
    expect((await pool.query("SELECT count(*) FROM settings WHERE key = 'test.value' AND value = '99999'::jsonb")).rows[0].count).toBe('0');
  });

  it('تغيير إعداد بيغيّر السلوك فوراً بدون إعادة تشغيل ولا نشر', async () => {
    const attempt = (pw) => fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ email: EMAIL, password: pw }) });
    // الافتراضي 8: ثلاث محاولات غلط كلها 401
    for (let i = 0; i < 3; i++) expect((await attempt('wrong-password-123')).status).toBe(401);
    // أحمد بيخفّض الحد لـ 3 من الشاشة (جلسته) → المحاولة الرابعة بتتوقّف حالاً
    expect((await j('PUT', '/api/settings/auth.maxFailsPerIp', { body: { value: 3 }, cookie })).status).toBe(200);
    expect((await attempt('wrong-password-123')).status).toBe(429);
    // ورجّعه 100 → بتفتح من جديد بدون نشر
    expect((await j('PUT', '/api/settings/auth.maxFailsPerIp', { body: { value: 100 }, cookie })).status).toBe(200);
    expect((await attempt('wrong-password-123')).status).toBe(401);
    expect((await attempt(PASSWORD)).status).toBe(200);
    // ومدة الجلسة بتنطبق على الكوكي الجديدة
    expect((await j('PUT', '/api/settings/auth.sessionDays', { body: { value: 2 }, cookie })).status).toBe(200);
    expect((await attempt(PASSWORD)).headers.get('set-cookie')).toMatch(/Max-Age=172800/);
  });

  it('التوكنات: الاسم فريد، التوكن ما بينخزّن، الإلغاء بيقفله، وبينسجّل حدث', async () => {
    const t = await mint('agent-one', ['events:read']);
    expect((await j('POST', '/api/tokens', { body: { name: 'AGENT-ONE', scopes: ['events:read'] }, cookie })).status).toBe(409);
    expect((await j('POST', '/api/tokens', { body: { name: 'x', scopes: ['events:read'] }, cookie })).status).toBe(422); // اسم قصير
    expect((await j('POST', '/api/tokens', { body: { name: 'bad-scope', scopes: ['everything'] }, cookie })).status).toBe(422);
    expect((await j('POST', '/api/tokens', { body: { name: 'no-scope', scopes: [] }, cookie })).status).toBe(422);
    expect((await j('POST', '/api/tokens', { body: { name: 'cli', scopes: ['events:read'] }, cookie })).status).toBe(422); // اسم محجوز (ما يتشبّه بأوامر الخادم)
    expect((await j('DELETE', `/api/tokens/${'-'.repeat(36)}`, { cookie })).status).toBe(405); // معرّف غلط: رفض عادي مش 500
    const stored = (await pool.query('SELECT token_hash FROM api_tokens WHERE id = $1', [t.id])).rows[0].token_hash;
    expect(stored).not.toContain(t.token);
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect((await j('GET', '/api/events', { token: t.token })).status).toBe(200);
    expect((await j('DELETE', `/api/tokens/${t.id}`, { cookie })).status).toBe(200);
    expect((await j('GET', '/api/events', { token: t.token })).status).toBe(401);
    expect((await j('DELETE', `/api/tokens/${t.id}`, { cookie })).status).toBe(404);
    const verbs = (await j('GET', '/api/events?limit=200', { cookie })).body.events.map((e) => e.verb);
    expect(verbs).toEqual(expect.arrayContaining(['token.create', 'token.revoke', 'setting.update', 'owner.create']));
    const all = JSON.stringify((await j('GET', '/api/events?limit=200', { cookie })).body);
    expect(all).not.toContain(t.token);
  });

  it('سجل الأحداث للإضافة بس: ما بيتعدّل ولا بيتمسح ولا بيتفرّغ', async () => {
    await expect(pool.query("UPDATE events SET summary = 'x'")).rejects.toThrow(/append-only/);
    await expect(pool.query('DELETE FROM events')).rejects.toThrow(/append-only/);
    await expect(pool.query('TRUNCATE events')).rejects.toThrow(/append-only/);
  });

  it('الجلسة: كتابة من عنوان غريب مرفوضة، وحد الأحداث مضبوط', async () => {
    expect((await j('PUT', '/api/settings/test.value', { body: { value: 30 }, cookie, headers: { origin: 'https://evil.example' } })).status).toBe(400);
    expect((await j('PUT', '/api/settings/test.value', { body: { value: 30 }, cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(400);
    const id = (await mint('csrf-target', ['events:read'])).id;
    expect((await j('DELETE', `/api/tokens/${id}`, { cookie, headers: { origin: 'https://evil.example' } })).status).toBe(400);
    expect((await j('DELETE', `/api/tokens/${id}`, { cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(400);
    expect((await j('GET', '/api/tokens', { cookie })).body.tokens.find((x) => x.id === id).active).toBe(true);
    expect((await j('PUT', '/api/settings/test.value', { body: { value: 30 }, cookie, headers: { 'content-type': 'text/plain' } })).status).toBe(400);
    expect((await j('GET', '/api/events?limit=100000', { cookie })).body.events.length).toBeLessThanOrEqual(200);
    expect((await j('GET', '/api/events?limit=abc', { cookie })).status).toBe(200);
  });

  it('تغيير من عملية ثانية (SQL مباشر) بيبان بعد انتهاء مدة التخزين؛ وقيمة تالفة بترجع للافتراضي', async () => {
    const read = async () => (await j('GET', '/api/settings', { cookie })).body.settings.find((x) => x.key === 'test.value').value;
    await pool.query("UPDATE settings SET value = '77'::jsonb WHERE key = 'test.value'");
    await new Promise((r) => setTimeout(r, 1200)); // مدة التخزين 1000ms
    expect(await read()).toBe(77);
    await pool.query("UPDATE settings SET value = '\"oops\"'::jsonb WHERE key = 'test.value'");
    await new Promise((r) => setTimeout(r, 1200));
    expect(await read()).toBe(5);
  });

  it('محاولات توكن غلط كتير من نفس العنوان: 429', async () => {
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await j('GET', '/api/settings', { token: `msh_${'y'.repeat(40)}` })).status;
    expect(last).toBe(429);
  });
});
