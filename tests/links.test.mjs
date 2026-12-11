// المرحلة 5 — القفل الأول: فيديو واحد بخمس أشكال = صف واحد و4 رفض بتسمّي الأصلي؛ رابط من صفحتي مرفوض. على قاعدة حقيقية.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const YT = 'dQw4w9WgXcQ';

describe.skipIf(!DB)('القفل الأول: الروابط', () => {
  let pool, server, base, cookie, fakeResolve;
  const j = async (method, path, { body, token, headers = {} } = {}) => {
    const r = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const add = (url, extra = {}) => j('POST', '/api/links', { body: { url, ...extra } });
  const count = async (t) => Number((await pool.query(`SELECT count(*) FROM ${t}`)).rows[0].count);
  const eventsCount = () => count('events');
  const mint = async (name, scopes) => (await j('POST', '/api/tokens', { body: { name, scopes } })).body;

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
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    fakeResolve = async (url) => (url.includes('vm.tiktok.com/GOOD') ? { platform: 'tiktok', id: '7234567890123456789', canonical: 'https://www.tiktok.com/video/7234567890123456789', handle: null } : { error: 'unresolved' });
    server = srvmod.createApp({ auth, pool, settings, tokens: createTokens({ pool }), links: createLinks({ pool, resolve: fakeResolve }) });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('فيديو واحد بخمس أشكال: صف واحد وأربع رفض بتسمّي الأصلي', async () => {
    const first = await add(`https://www.youtube.com/watch?v=${YT}`);
    expect(first.status).toBe(201);
    expect(first.body.link).toMatchObject({ platform: 'youtube', platformVideoId: YT, canonicalUrl: `https://www.youtube.com/watch?v=${YT}` });
    const code = first.body.link.code;
    for (const shape of [`https://youtu.be/${YT}?si=abc`, `https://www.youtube.com/shorts/${YT}`, `https://m.youtube.com/watch?v=${YT}&feature=share&t=9`, `https://www.youtube.com/embed/${YT}`]) {
      const r = await add(shape);
      expect(r.status, shape).toBe(409);
      expect(r.body.error).toBe('duplicate');
      expect(r.body.original).toMatchObject({ code, platform: 'youtube', canonicalUrl: `https://www.youtube.com/watch?v=${YT}`, foundBy: EMAIL });
    }
    expect(await count('link')).toBe(1);
  });

  it('طلبات متوازية لنفس الفيديو بأشكال مختلفة: صف واحد بالضبط (القاعدة هي اللي بتقفل)', async () => {
    const id = 'AAAAAAAAAAA';
    const shapes = [`https://youtu.be/${id}`, `https://www.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`, `https://m.youtube.com/watch?v=${id}&t=1`, `https://www.youtube.com/embed/${id}`, `youtube.com/live/${id}`];
    const rs = await Promise.all([...shapes, ...shapes].map((u) => add(u)));
    expect(rs.filter((r) => r.status === 201).length).toBe(1);
    expect(rs.filter((r) => r.status === 409).length).toBe(shapes.length * 2 - 1);
    expect((await pool.query('SELECT count(*) FROM link WHERE platform_video_id = $1', [id])).rows[0].count).toBe('1');
  });

  it('الرفض ما بيكتب شي (لا حساب جديد ولا حدث) وما بيحرق رقم من التسلسل', async () => {
    const first = await add(`https://www.tiktok.com/@seqtest/video/7300000000000000001`);
    expect(first.status).toBe(201);
    const accounts = await count('source_account');
    const ev = await eventsCount();
    const again = await add(`https://www.tiktok.com/@other/video/7300000000000000001`, { account: 'newcreator' });
    expect(again.status).toBe(409);
    expect(await count('source_account')).toBe(accounts);
    expect(await eventsCount()).toBe(ev);
    const next = await add(`https://www.tiktok.com/@seqtest/video/7300000000000000002`);
    expect(Number(next.body.link.code.slice(1))).toBe(Number(first.body.link.code.slice(1)) + 1);
  });

  it('صفحة أحمد ما بتنخفي بحقل account مختلف؛ والتوكن ما بيشوف الإيميل ولا تفاصيل المنع', async () => {
    await j('POST', '/api/accounts', { body: { platform: 'tiktok', handle: 'ownhide', isOwn: true } });
    const sneaky = await add('https://www.tiktok.com/@ownhide/video/7300000000000000050', { account: 'someoneelse' });
    expect(sneaky).toMatchObject({ status: 422, body: { error: 'own_page', account: 'ownhide' } });
    const tok = await mint('writer-hide', ['links:write']);
    const viaToken = await j('POST', '/api/links', { token: tok.token, body: { url: 'https://www.tiktok.com/@ownhide/video/7300000000000000051' } });
    expect(viaToken).toMatchObject({ status: 422, body: { error: 'refused' } });
    expect(JSON.stringify(viaToken.body)).not.toContain('ownhide');
    const first = await add('https://www.tiktok.com/@_under/video/7300000000000000052');
    expect(first.status).toBe(201);
    const dupTok = await j('POST', '/api/links', { token: tok.token, body: { url: 'https://www.tiktok.com/@_under/video/7300000000000000052' } });
    expect(dupTok.status).toBe(409);
    expect(dupTok.body.original.foundBy).toBe('owner');
    expect(dupTok.body.original.foundBy).not.toContain('@');
  });

  it('رابط بدون معرّف: العنوان المنظَّف هو الهوية', async () => {
    expect((await add('https://Example.com/v/clip.mp4?utm_source=x&b=2&a=1')).status).toBe(201);
    const r = await add('http://www.example.com/v/clip.mp4/?a=1&b=2&fbclid=zz'); // http وwww: نفس الصفحة
    expect(r.status).toBe(409);
    const r2 = await add('https://example.com/v/clip.mp4?b=2&a=1#frag');
    expect(r2.status).toBe(409);
    expect(r2.body.original.canonicalUrl).toBe('https://example.com/v/clip.mp4?a=1&b=2');
  });

  it('الرابط القصير بيتحلّ ثم بينقفل مثل غيره؛ اللي ما انحلّ مرفوض', async () => {
    const a = await add('https://vm.tiktok.com/GOOD1/');
    expect(a.status).toBe(201);
    expect(a.body.link.platformVideoId).toBe('7234567890123456789');
    const b = await add('https://www.tiktok.com/@someone/video/7234567890123456789');
    expect(b.status).toBe(409);
    expect(b.body.original.code).toBe(a.body.link.code);
    expect((await add('https://vm.tiktok.com/BAD/')).body).toEqual({ error: 'unresolved' });
  });

  it('رابط من صفحتي مرفوض (بالحساب الظاهر بالعنوان أو بالحساب اللي بيرسله الوكيل) وما بينكتب شي', async () => {
    expect((await j('POST', '/api/accounts', { body: { platform: 'tiktok', handle: '@My.Page', isOwn: true } })).status).toBe(201);
    expect((await j('POST', '/api/accounts', { body: { platform: 'instagram', handle: 'mybrand', isOwn: true } })).status).toBe(201);
    const links0 = await count('link');
    const events0 = await eventsCount();
    const viaUrl = await add('https://www.tiktok.com/@MY.page/video/7999999999999999999');
    expect(viaUrl).toMatchObject({ status: 422, body: { error: 'own_page', platform: 'tiktok', account: 'my.page' } });
    expect((await add('https://www.instagram.com/mybrand/reel/Cabc12345/')).body.error).toBe('own_page');
    // الوكيل بيعرف الحساب من مصدر ثاني: بيبعته صراحة
    expect((await add('https://www.instagram.com/reel/Cxyz98765/', { account: '@MyBrand' })).body.error).toBe('own_page');
    expect(await count('link')).toBe(links0);
    expect(await eventsCount()).toBe(events0); // الرفض مش كتابة
    // صفحة غيري على نفس المنصة: عادي، وبيتسجّل حسابها
    expect((await add('https://www.tiktok.com/@someone.else/video/7888888888888888888')).status).toBe(201);
    expect((await pool.query("SELECT is_own FROM source_account WHERE platform = 'tiktok' AND handle = 'someone.else'")).rows[0].is_own).toBe(false);
  });

  it('مصدر ممنوع مرفوض والسبب بالرد؛ وبعد رفع المنع بينقبل', async () => {
    await j('POST', '/api/accounts', { body: { platform: 'facebook', handle: 'badpage', blockedReason: 'محتوى مرفوض' } });
    const r = await add('https://www.facebook.com/BadPage/videos/1234567890123/');
    expect(r).toMatchObject({ status: 422, body: { error: 'blocked_source', account: 'badpage', reason: 'محتوى مرفوض' } });
    await j('POST', '/api/accounts', { body: { platform: 'facebook', handle: 'badpage', blockedReason: null } });
    expect((await add('https://www.facebook.com/BadPage/videos/1234567890123/')).status).toBe(201);
  });

  it('مرفوض: عنوان مش رابط، IP داخلي، منتج مجهول، حساب غلط', async () => {
    for (const u of ['', 'nonsense', 'http://169.254.169.254/latest', 'http://localhost:8080/x', 'javascript:alert(1)']) expect((await add(u)).body.error, u).toBe('bad_url');
    expect((await add(`https://youtu.be/BBBBBBBBBBB`, { productCode: 'NOPE' })).body.error).toBe('unknown_product');
    expect((await add(`https://youtu.be/BBBBBBBBBBB`, { account: '!!bad!!' })).body.error).toBe('bad_account');
    expect((await j('POST', '/api/links', { body: { url: 5 } })).body.error).toBe('bad_url');
    expect((await pool.query("SELECT count(*) FROM link WHERE platform_video_id = 'BBBBBBBBBBB'")).rows[0].count).toBe('0');
  });

  it('منتجات: إنشاء وتعديل، الكود فريد بدون حساسية للحروف، والرابط بيربط بالمنتج', async () => {
    expect((await j('POST', '/api/products', { body: { code: 'P-100', name: 'منتج تجريبي', kind: 'exact' } })).status).toBe(201);
    expect((await j('POST', '/api/products', { body: { code: 'p-100', name: 'اسم جديد', kind: 'fit' } })).status).toBe(200);
    expect((await j('GET', '/api/products')).body.products).toMatchObject([{ code: 'P-100', name: 'اسم جديد', kind: 'fit', active: true }]);
    for (const b of [{ code: '', name: 'x', kind: 'fit' }, { code: 'P-1', name: '', kind: 'fit' }, { code: 'P-1', name: 'x', kind: 'maybe' }]) expect((await j('POST', '/api/products', { body: b })).status).toBe(422);
    const r = await add('https://youtu.be/CCCCCCCCCCC', { productCode: 'p-100' });
    expect(r.status).toBe(201);
    expect((await j('GET', '/api/links?limit=3')).body.links[0]).toMatchObject({ platform: 'youtube', productCode: 'P-100' });
    await j('POST', '/api/products', { body: { code: 'P-100', name: 'x', kind: 'fit', active: false } });
    expect((await add('https://youtu.be/DDDDDDDDDDD', { productCode: 'P-100' })).body.error).toBe('unknown_product'); // منتج موقوف
  });

  it('كل كتابة حدث؛ التوكنات: links:write بيضيف، بدونها 403، وتعديل «صفحاتي» لجلسة أحمد بس', async () => {
    const w = await mint('finder', ['links:write', 'links:read']);
    const before = await eventsCount();
    expect((await j('POST', '/api/links', { body: { url: 'https://youtu.be/EEEEEEEEEEE' }, token: w.token })).status).toBe(201);
    expect(await eventsCount()).toBe(before + 1); // حدث واحد: link.add (بدون حساب ما في حدث حساب)
    const ev = (await j('GET', '/api/events?limit=5')).body.events.find((e) => e.verb === 'link.add');
    expect(ev.actor).toMatch(/^token:finder#/);
    const r = await mint('reader', ['links:read']);
    expect((await j('POST', '/api/links', { body: { url: 'https://youtu.be/FFFFFFFFFFF' }, token: r.token })).status).toBe(403);
    expect((await j('GET', '/api/links', { token: r.token })).status).toBe(200);
    expect((await j('GET', '/api/products', { token: r.token })).status).toBe(403); // ما عنده catalog:read
    const c = await mint('cataloger', ['catalog:write', 'catalog:read']);
    expect((await j('POST', '/api/products', { body: { code: 'P-200', name: 'من وكيل', kind: 'exact' }, token: c.token })).status).toBe(201);
    // وكيل بصلاحية الكتابة ما بيقدر يشيل علامة «صفحتي» ولا يعلّم حساب
    expect((await j('POST', '/api/accounts', { body: { platform: 'tiktok', handle: 'my.page', isOwn: false }, token: c.token })).status).toBe(403);
    expect((await pool.query("SELECT is_own FROM source_account WHERE handle = 'my.page'")).rows[0].is_own).toBe(true);
    expect((await j('GET', '/api/accounts', { token: c.token })).status).toBe(200);
  });

  it('القاعدة نفسها بتمنع التكرار والقيم الغلط (بدون المرور بالكود)', async () => {
    await expect(pool.query("INSERT INTO link (platform, platform_video_id, canonical_url, raw_url, found_by) VALUES ('youtube', $1, 'x', 'x', 't')", [YT])).rejects.toThrow(/duplicate key/);
    await expect(pool.query("INSERT INTO link (platform, canonical_url, raw_url, found_by) VALUES ('web', 'https://example.com/v/clip.mp4?a=1&b=2', 'x', 't')")).rejects.toThrow(/duplicate key/);
    await expect(pool.query("INSERT INTO link (platform, platform_video_id, canonical_url, raw_url, found_by) VALUES ('myspace', '1', 'x', 'x', 't')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO source_account (platform, handle) VALUES ('tiktok', 'MixedCase')")).rejects.toThrow();
    await expect(pool.query("INSERT INTO source_account (platform, handle) VALUES ('tiktok', 'my.page')")).rejects.toThrow(/duplicate key/);
    await expect(pool.query("INSERT INTO product (code, name, kind) VALUES ('P-100', 'x', 'exact')")).rejects.toThrow(/duplicate key/);
  });
});
