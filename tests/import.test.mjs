// المرحلة 6: الخزنة المشفّرة والاستيراد. الحساب لازم يسكّر للصف الأخير؛ تشغيل ثاني بنفس الملف ما بيكرّر شي. على قاعدة حقيقية، وجوجل مزيّف.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const SECRET = 'z'.repeat(40);
const F = (n) => `${n}`.padEnd(12, 'x'); // معرّف ملف بشكل صحيح
const YT = (i) => `https://www.youtube.com/watch?v=aaaaaaaaa${String(i).padStart(2, '0')}`;

describe.skipIf(!DB)('الخزنة والاستيراد', () => {
  let pool, server, base, cookie, importer, vault, links;
  let checkFails = null;
  const files = new Map();
  const google = { rows: async (id, tab) => {
    const f = files.get(`${id}|${tab ?? ''}`) ?? files.get(id);
    if (!f) throw Object.assign(new Error('google_not_found'), { code: 'google_not_found' });
    return f;
  } };
  const j = async (method, path, { body, token } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : { cookie }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const count = async (t) => Number((await pool.query(`SELECT count(*) FROM ${t}`)).rows[0].count);
  const src = (id, entity, file, mapping, tab) => importer.saveSource({ id, entity, file, tab, mapping }, EMAIL);
  const sum = (r) => r.stored + r.updated + r.unchanged + r.refused;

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
    const { createVault } = await import('../server/vault.mjs');
    const { createImporter } = await import('../server/importer.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: SECRET, BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    links = createLinks({ pool });
    vault = createVault({ pool, secret: SECRET });
    importer = createImporter({ pool, google, links });
    server = srvmod.createApp({ auth, pool, settings, tokens: createTokens({ pool }), links, vault, importer, google: { check: async () => { if (checkFails) throw Object.assign(new Error('x'), { code: checkFails }); return { files: [{ id: 'F1', name: 'f', mimeType: 'text/csv' }], firstSheet: null }; } } });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('فحص القراءة: جلسة المالك بس، وأخطاء جوجل بأكوادها بدون تسريب', async () => {
    expect((await j('POST', '/api/connect/check', { body: {} })).body.files[0].name).toBe('f');
    const { createTokens } = await import('../server/tokens.mjs');
    const t = await createTokens({ pool }).create({ name: 'chk-probe', scopes: ['catalog:read', 'catalog:write'] }, EMAIL);
    expect((await j('POST', '/api/connect/check', { token: t.token, body: {} })).status).toBe(403);
    checkFails = 'google_denied';
    expect((await j('POST', '/api/connect/check', { body: {} })).body).toEqual({ error: 'google_denied' });
    checkFails = 'google_key_missing';
    expect((await j('POST', '/api/connect/check', { body: {} })).status).toBe(409);
    checkFails = null;
  });

  it('الخزنة: مشفّرة بالقاعدة، القيمة ما بترجع، التوكن ممنوع، والمفتاح الغلط مرفوض', async () => {
    const sa = JSON.stringify({ type: 'service_account', client_email: 'a@b.iam.gserviceaccount.com', private_key: `-----BEGIN ${'PRIVATE'} KEY-----\nMIIsecretsecretsecret\n-----END ${'PRIVATE'} KEY-----\n` });
    expect((await j('PUT', '/api/vault/google.serviceAccount', { body: { value: sa } })).status).toBe(200);
    expect((await j('PUT', '/api/vault/mediabuyer.baseUrl', { body: { value: 'https://mediabuyer.zakiai.io/' } })).status).toBe(200);
    expect((await j('PUT', '/api/vault/mediabuyer.token', { body: { value: 'tok_abcdefghijklmnop' } })).status).toBe(200);
    const stored = (await pool.query('SELECT name, ciphertext FROM vault')).rows;
    expect(stored.length).toBe(3);
    expect(JSON.stringify(stored)).not.toMatch(/MIIsecret|tok_abcdef|mediabuyer\.zakiai/);
    const list = await j('GET', '/api/vault');
    expect(JSON.stringify(list.body)).not.toMatch(/MIIsecret|tok_abcdef/);
    const g = list.body.keys.find((k) => k.name === 'google.serviceAccount');
    expect(g.hint).toBe('a@b.iam.gserviceaccount.com'); // الإيميل بس بينعرض بعد الرفع
    expect(Object.keys(g).sort()).toEqual(['hint', 'name', 'readable', 'secret', 'set', 'updatedAt', 'updatedBy']); // ولا حقل فيه المفتاح
    expect(list.body.keys.find((k) => k.name === 'mediabuyer.token').hint).toBeUndefined();
    const odd = JSON.stringify({ type: 'service_account', client_email: 'not an email', private_key: `-----BEGIN ${'PRIVATE'} KEY-----\nx\n` });
    expect((await j('PUT', '/api/vault/google.serviceAccount', { body: { value: odd } })).status).toBe(422); // الخادم بيرفض إيميل مش صالح
    const byName = Object.fromEntries(list.body.keys.map((k) => [k.name, k]));
    expect(byName['google.serviceAccount']).toMatchObject({ secret: true, set: true });
    expect(byName['google.serviceAccount'].value).toBeUndefined();
    expect(byName['mediabuyer.baseUrl'].value).toBe('https://mediabuyer.zakiai.io/'); // مش سر: بتنعرض
    expect(await vault.get('mediabuyer.token')).toBe('tok_abcdefghijklmnop');
    // أحداث بدون قيمة
    const ev = (await pool.query("SELECT summary FROM events WHERE verb = 'vault.set'")).rows;
    expect(ev.length).toBe(3);
    expect(JSON.stringify(ev)).not.toMatch(/tok_abcdef|MIIsecret/);
    // رفض
    expect((await j('PUT', '/api/vault/google.serviceAccount', { body: { value: '{"a":1}' } })).body.error).toBe('not_service_account');
    expect((await j('PUT', '/api/vault/mediabuyer.baseUrl', { body: { value: 'http://127.0.0.1/' } })).body.error).toBe('bad_url');
    for (const bad of ['https://localhost./', 'https://foo.localhost/', 'https://metadata.google.internal./', 'https://127.0.0.1.nip.io/', 'https://svc.default.svc/', 'https://example.com:6379/', 'https://user:pw@example.com/', 'https://example.com/path']) {
      expect((await j('PUT', '/api/vault/mediabuyer.baseUrl', { body: { value: bad } })).body?.error, bad).toBe('bad_url');
    }
    expect((await j('PUT', '/api/vault/mediabuyer.baseUrl', { body: { value: 'https://MediaBuyer.Zakiai.io.' } })).status).toBe(200);
    expect((await vault.list()).find((k) => k.name === 'mediabuyer.baseUrl').value).toBe('https://mediabuyer.zakiai.io/');
    expect((await j('PUT', '/api/vault/mediabuyer.baseUrl', { body: { value: 'https://mediabuyer.zakiai.io/' } })).status).toBe(200);
    expect((await j('PUT', '/api/vault/other.thing', { body: { value: 'x'.repeat(20) } })).status).toBe(404);
    // توكن بكل الصلاحيات ما بيقرا ولا بيكتب الخزنة
    const tok = (await j('POST', '/api/tokens', { body: { name: 'vault-probe', scopes: ['catalog:read', 'catalog:write', 'links:write'] } })).body.token;
    expect((await j('GET', '/api/vault', { token: tok })).status).toBe(403);
    expect((await j('PUT', '/api/vault/mediabuyer.token', { token: tok, body: { value: 'tok_zzzzzzzzzzzzzzzzz' } })).status).toBe(403);
    expect((await j('POST', '/api/import/sources/x/run', { token: tok, body: {} })).status).toBe(403);
    // AUTH_SECRET مختلف = ما بينفتح، والشاشة بتعرف إنه «موجود بس مش مقروء»
    const { createVault } = await import('../server/vault.mjs');
    const other = createVault({ pool, secret: 'y'.repeat(40) });
    expect(await other.get('mediabuyer.token')).toBeNull();
    expect(await other.state('mediabuyer.token')).toBe('unreadable');
    expect((await other.list()).find((k) => k.name === 'mediabuyer.token')).toMatchObject({ set: true, readable: false });
    // التوكن ما بيشوف الإيميل ولا اسم مصدر الاستيراد بسجل الأحداث
    const evs = (await j('GET', '/api/events?limit=50', { token: (await j('POST', '/api/tokens', { body: { name: 'ev-probe', scopes: ['events:read'] } })).body.token })).body.events;
    expect(evs.every((e) => e.actor === 'owner' || e.actor.startsWith('token:'))).toBe(true);
    // إزالة
    expect((await j('DELETE', '/api/vault/mediabuyer.token')).status).toBe(200);
    expect(await vault.get('mediabuyer.token')).toBeNull();
  });

  it('منتجات: صف لكل منتج، التشغيل الثاني ما بيغيّر شي، وتعديل بالملف بيتعدّل', async () => {
    files.set(F('prod'), [['x'], ['كود المنتج', 'اسم المنتج', 'النوع'], ['P1', 'مكنسة', 'دقيق'], ['P2', 'حامل', ''], ['', 'بدون كود', ''], [], ['p1', 'مكرر', '']]);
    expect((await src('products', 'products', F('prod'), {})).status).toBe(201);
    const r1 = await importer.run('products', EMAIL);
    expect(r1).toMatchObject({ status: 200, body: { in: 4, stored: 2, refused: 2, blank: 1, unchanged: 0 } });
    expect(sum(r1.body)).toBe(r1.body.in);
    expect((await pool.query("SELECT kind FROM product WHERE code = 'P1'")).rows[0].kind).toBe('exact');
    const r2 = await importer.run('products', EMAIL);
    expect(r2.body).toMatchObject({ in: 4, stored: 0, unchanged: 2, refused: 2 });
    files.set(F('prod'), [['كود المنتج', 'اسم المنتج', 'النوع'], ['P1', 'مكنسة ذكية', 'دقيق'], ['P2', 'حامل', '']]);
    expect((await importer.run('products', EMAIL)).body).toMatchObject({ in: 2, updated: 1, unchanged: 1, refused: 0 });
    expect(await count('product')).toBe(2);
  });

  it('روابط: ست حالات، الحساب بيسكّر، التكرار بيسمّي الأصلي، وإعادة التشغيل ما بتكرّر', async () => {
    await links.saveAccount({ platform: 'tiktok', handle: 'mine', isOwn: true }, EMAIL);
    files.set(F('links'), [
      ['الرابط', 'المنتج'],
      [YT(1), 'P1'],
      [`https://youtu.be/${YT(1).slice(-11)}?si=zz`, 'P1'], // نفس الفيديو بشكل ثاني (تكرار داخل الملف)
      [YT(2), ''],
      ['https://www.tiktok.com/@mine/video/7300000000000000001', 'P1'], // صفحتي
      ['not a link', ''],
      ['', ''],
      [YT(3), 'NOPE'], // منتج مجهول
    ]);
    await src('links1', 'links', F('links'), {});
    const r1 = await importer.run('links1', EMAIL);
    expect(r1.body).toMatchObject({ state: 'done', in: 6, stored: 2, refused: 4, blank: 1 });
    expect(sum(r1.body)).toBe(r1.body.in);
    const refs = (await importer.refusals(r1.body.runId)).rows;
    expect(refs.map((x) => x.reason).sort()).toEqual(['bad_url', 'duplicate', 'own_page', 'unknown_product']);
    expect(refs.find((x) => x.reason === 'duplicate').detail).toMatch(/^L\d+$/);
    expect(await count('link')).toBe(2);
    const r2 = await importer.run('links1', EMAIL);
    expect(r2.body).toMatchObject({ in: 6, stored: 0, unchanged: 2, refused: 4 });
    expect(await count('link')).toBe(2);
  });

  it('فيديوهات: ربط بالمنتج والرابط المرجعي والأب، والأعمدة الزايدة بتنحفظ، وأرقام الجوال بتنخفي', async () => {
    files.set(F('videos'), [
      ['كود الفيديو', 'المنتج', 'هوك', 'السيناريو', 'رابط المرجع', 'الأصل', 'ملاحظة'],
      ['V1', 'P1', 'هوك أول', 'سيناريو أ', YT(1), '', 'كلم 0791234567 غداً'],
      ['V2', 'P1', 'هوك ثاني', 'سيناريو أ', YT(1), 'V1', ''],
      ['V3', '', '', '', YT(4), '', ''],
      ['v1', 'P1', '', '', '', '', ''], // نفس الكود
      ['V4', 'NOPE', '', '', '', '', ''],
      ['V5', 'P2', '', '', 'https://www.tiktok.com/@mine/video/7300000000000000002', '', ''], // مرجع من صفحتي: الفيديو بيبقى والرابط ملاحظة
    ]);
    await src('videos1', 'videos', F('videos'), {});
    const r1 = await importer.run('videos1', EMAIL);
    expect(r1.body).toMatchObject({ in: 6, stored: 4, refused: 2 });
    expect(sum(r1.body)).toBe(r1.body.in);
    const v1 = (await pool.query("SELECT v.*, p.code AS pc, l.seq FROM video v LEFT JOIN product p ON p.id = v.product_id LEFT JOIN link l ON l.id = v.reference_link_id WHERE v.code = 'V1'")).rows[0];
    expect(v1).toMatchObject({ pc: 'P1', hook_text: 'هوك أول' });
    expect(JSON.stringify(v1.extra)).toContain('[رقم]');
    expect(JSON.stringify(v1.extra)).not.toContain('0791234567');
    const v2 = (await pool.query("SELECT reference_link_id, parent_code FROM video WHERE code = 'V2'")).rows[0];
    expect(v2.parent_code).toBe('V1');
    expect(v2.reference_link_id).toBe(v1.reference_link_id); // نفس الرابط، قفل الرابط رجّع الأصلي
    expect((await pool.query("SELECT extra FROM video WHERE code = 'V5'")).rows[0].extra.referenceRefused).toBe('own_page');
    expect((await pool.query("SELECT reference_link_id FROM video WHERE code = 'V3'")).rows[0].reference_link_id).not.toBeNull();
    const r2 = await importer.run('videos1', EMAIL);
    expect(r2.body).toMatchObject({ in: 6, stored: 0, unchanged: 4, refused: 2 });
  });

  it('إعلانات: ربط بالفيديو، مجهول مرفوض، وتعديل الاسم بيتعدّل', async () => {
    files.set(F('ads'), [['Ad ID', 'Creative Code', 'Ad Name', 'Country'], ['120001', 'V1', 'V1 | SY', 'SY'], ['120002', 'V2', 'V2 | JO', 'JO'], ['120003', 'V9', 'x', 'JO'], ['12', 'V1', '', '']]);
    await src('ads1', 'ads', F('ads'), {});
    const r1 = await importer.run('ads1', EMAIL);
    expect(r1.body).toMatchObject({ in: 4, stored: 2, refused: 2 });
    expect((await importer.refusals(r1.body.runId)).rows.map((x) => x.reason).sort()).toEqual(['bad_ad_id', 'unknown_video']);
    files.get(F('ads'))[1][2] = 'V1 | SY | new';
    expect((await importer.run('ads1', EMAIL)).body).toMatchObject({ updated: 1, unchanged: 1, refused: 2 });
    expect((await importer.counts())).toMatchObject({ products: 2, videos: 4, ads: 2 });
  });

  it('ورقة بعنوان بعد سطور فاضية، وربط يدوي لعمود غريب، وملف ناقص بيفشل بسبب واضح', async () => {
    files.set(`${F('sheet')}|تيمو`, [['عنوان الجدول'], [''], ['كود', 'اسم', 'عمودي'], ['P9', 'تيمو 9', 'مخصّص']]);
    await src('sheet1', 'products', F('sheet'), {}, 'تيمو');
    expect((await importer.preview('sheet1')).body).toMatchObject({ headerRow: 2, missing: [], rowCount: 1, mapped: { code: 'كود', name: 'اسم', kind: null } });
    expect((await importer.run('sheet1', EMAIL)).body).toMatchObject({ stored: 1 });
    files.set(F('odd'), [['A', 'B'], ['P8', 'ثمانية']]);
    await src('odd1', 'products', F('odd'), { code: 'A', name: 'B' });
    expect((await importer.run('odd1', EMAIL)).body).toMatchObject({ stored: 1 });
    files.set(F('bad'), [['x', 'y'], ['1', '2']]);
    await src('bad1', 'products', F('bad'), {});
    const bad = await importer.run('bad1', EMAIL);
    expect(bad).toMatchObject({ status: 502, body: { state: 'failed', error: 'missing:code,name', in: 0 } });
    await src('gone1', 'products', F('nofile'), {});
    expect((await importer.run('gone1', EMAIL)).body).toMatchObject({ state: 'failed', error: 'google_not_found' });
  });

  it('الواجهة: معاينة وتشغيل بالخلفية (202) ثم النتيجة بالتشغيلات والرفض؛ والمصدر الغلط مرفوض', async () => {
    expect((await j('PUT', '/api/import/sources/api1', { body: { entity: 'products', file: 'https://docs.google.com/spreadsheets/d/' + F('prod') + '/edit', mapping: {} } })).status).toBe(201);
    expect((await j('PUT', '/api/import/sources/api2', { body: { entity: 'products', file: 'https://evil.example/x', mapping: {} } })).body.error).toBe('bad_file');
    expect((await j('PUT', '/api/import/sources/api3', { body: { entity: 'products', file: F('prod'), mapping: { nonsense: 'x' } } })).body.error).toBe('bad_mapping');
    const pv = await j('POST', '/api/import/sources/api1/preview', { body: {} });
    expect(pv.body).toMatchObject({ rowCount: 2, missing: [] });
    const go = await j('POST', '/api/import/sources/api1/run', { body: {} });
    expect(go.status).toBe(202);
    let run;
    for (let i = 0; i < 50 && !run; i++) {
      const rs = (await j('GET', '/api/import/runs?source=api1')).body.runs;
      run = rs.find((x) => x.id === go.body.runId && x.state !== 'running');
      if (!run) await new Promise((r) => setTimeout(r, 40));
    }
    expect(run).toMatchObject({ state: 'done', in: 2, unchanged: 2 });
    const rf = await j('GET', `/api/import/runs/${go.body.runId}/refusals`);
    expect(rf.status).toBe(200);
    expect(rf.body.total).toBe(0);
    expect((await j('POST', '/api/import/sources/nope/run', { body: {} })).status).toBe(404);
  });

  it('معرّفات الإعلان الطويلة ما بتنقنّع، والأرقام الهندية والفواصل بتنقنّع بالنص الحر، وصفحة الوسائط ما بتنفضح', async () => {
    const { cleanCell } = await import('../server/importer.mjs');
    expect(cleanCell('120212345678901234', false)).toBe('120212345678901234');
    expect(cleanCell('اتصل ٠٧٩١٢٣٤٥٦٧٨ غداً')).toBe('اتصل [رقم] غداً');
    expect(cleanCell('(079) 123-4567')).toBe('[رقم]');
    expect(cleanCell('https://www.tiktok.com/@a/video/7300000000000000001')).toContain('7300000000000000001');
    expect(cleanCell('https://x.com/p?phone=0791234567')).toBe('https://x.com/p?phone=[رقم]');
    const emoji = `${'a'.repeat(499)}😀`;
    expect(JSON.parse(JSON.stringify(cleanCell(emoji)))).toBe(`${'a'.repeat(499)}😀`); // ما بيتقطّع إيموجي لنصفين
    // صف إعلان بمعرّف 18 رقم بيدخل
    files.set(F('ads2'), [['Ad ID', 'Creative Code'], ['120212345678901234', 'V1']]);
    await src('ads2', 'ads', F('ads2'), {});
    expect((await importer.run('ads2', EMAIL)).body).toMatchObject({ stored: 1, refused: 0 });
  });

  it('مفتاح مكرر بعد صف فاشل: الصحيح بيدخل، وعمود النوع الناقص ما بيحوّل دقيق لمناسب، وخلية معرّف طويلة بتنرفض', async () => {
    files.set(F('prod2'), [['كود', 'اسم'], ['Q1', ''], ['Q1', 'منتج كيو'], ['x'.repeat(600), 'طويل']]);
    await src('prod2', 'products', F('prod2'), {});
    const r = await importer.run('prod2', EMAIL);
    expect(r.body).toMatchObject({ in: 3, stored: 1, refused: 2 });
    expect((await importer.refusals(r.body.runId)).rows.map((x) => x.reason).sort()).toEqual(['cell_too_long', 'missing_name']);
    // P1 دقيق: استيراد بدون عمود النوع ما بيغيّره
    files.set(F('prod3'), [['كود', 'اسم'], ['P1', 'مكنسة ذكية']]);
    await src('prod3', 'products', F('prod3'), {});
    expect((await importer.run('prod3', EMAIL)).body).toMatchObject({ unchanged: 1, updated: 0 });
    expect((await pool.query("SELECT kind FROM product WHERE code = 'P1'")).rows[0].kind).toBe('exact');
  });

  it('سطر عناوين: بنفضّل اللي فيه كل المطلوب (مش أول سطر فيه كلمة وحدة)، وبنعدّ الأسطر المنتخطاة', async () => {
    files.set(F('hdr'), [['name'], ['ملاحظة'], ['code', 'name'], ['H1', 'هاتش واحد']]);
    await src('hdr', 'products', F('hdr'), {});
    const r = await importer.run('hdr', EMAIL);
    expect(r.body).toMatchObject({ in: 1, stored: 1, skippedHead: 2 });
    expect((await importer.runs('hdr'))[0].skippedHead).toBe(2);
  });

  it('تشغيلة انقطعت (إيقاف الخادم) بتنعلّم وما بتحجز المصدر؛ وتشغيلة وحدة بالمرة للكل', async () => {
    await pool.query("INSERT INTO import_run (source_id, started_by) VALUES ('hdr', 'x')");
    expect((await importer.run('hdr', EMAIL)).status).toBe(409);
    await importer.recover();
    expect((await importer.runs('hdr'))[0]).toMatchObject({ state: 'failed', error: 'interrupted' });
    expect((await importer.run('hdr', EMAIL)).status).toBe(200);
  });

  it('القاعدة نفسها بتفحص الحساب وتمنع تشغيلتين لنفس المصدر', async () => {
    await expect(pool.query("UPDATE import_run SET rows_in = rows_in + 1 WHERE state = 'done' AND id = (SELECT id FROM import_run WHERE state = 'done' LIMIT 1)")).rejects.toThrow();
    await pool.query("INSERT INTO import_run (source_id, started_by) VALUES ('products', 'x')");
    expect((await importer.run('products', EMAIL)).status).toBe(409);
    await pool.query("UPDATE import_run SET state = 'failed' WHERE state = 'running'");
  });
});
