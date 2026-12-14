// قارئ hub-read.v1 (بنك الفيديو ونتائج التيست من الميديا باير): ساكت بدون مفتاح، المفتاح بالترويسة بس، تنقية صارمة، الناقص null مش صفر،
// الباب اللي ما نزل (404) مش عطل، والحكم للعرض بس. الاتصال نفسه مبدّل بمحاكي (ما في شبكة).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { createHubRead } from '../server/hubread.mjs';

const DB = process.env.TEST_DATABASE_URL ?? '';
if (process.env.CI && !DB) throw new Error('TEST_DATABASE_URL لازم يكون مضبوط بالـCI');
const EMAIL = 'owner@example.test';
const PASSWORD = 'correct horse battery';
const KEY = 'hubkey_0123456789abcdefghij';

const vaultOf = (values) => ({ get: async (k) => values[k] ?? null });
const settingsOf = (ttl = 0) => ({ get: async () => ttl });
const reply = (status, body) => ({ status, text: typeof body === 'string' ? body : JSON.stringify(body) });
const videoRow = (over = {}) => ({ job: 'J1', number: 'RDY01_V001', productCode: 'RDY01', status: 'ready', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', ...over });
const resultRow = (over = {}) => ({ number: 'RDY01_V001', productCode: 'RDY01', country: 'JO', verdict: 'running', decidedOn: null, basis: 'owner_rule_v2', confirmedOrders: null, ...over });
const page = (items, over = {}) => ({ schema: 'hub-read.v1', generatedAt: '2026-12-13T10:00:00Z', items, nextCursor: '', ...over });

function make({ values = { 'hub.baseUrl': 'https://buyer.example.test/', 'hub.token': KEY }, answer, ttl = 0, now } = {}) {
  const calls = [];
  const get = async (url, headers) => {
    calls.push({ url: String(url), headers });
    return typeof answer === 'function' ? answer(url, headers) : answer;
  };
  return { hub: createHubRead({ vault: vaultOf(values), settings: settingsOf(ttl), get, now }), calls };
}

describe('قارئ الميديا باير (hub-read.v1)', () => {
  it('fresh:true بيتخطّى الكاش، وبدونه نفس السؤال بيرجع من الكاش', async () => {
    const { hub, calls } = make({ ttl: 60, answer: reply(200, page([videoRow()])) });
    await hub.videos({});
    await hub.videos({});
    expect(calls.length).toBe(1);
    await hub.videos({}, { fresh: true });
    expect(calls.length).toBe(2);
  });

  it('بدون عنوان أو مفتاح: «ما انربط لسا»، ما بيعمل ولا نداء', async () => {
    for (const values of [{}, { 'hub.baseUrl': 'https://buyer.example.test/' }, { 'hub.token': KEY }]) {
      const { hub, calls } = make({ values, answer: reply(200, page([])) });
      expect(await hub.videos({})).toEqual({ linked: false });
      expect(await hub.testResults({})).toEqual({ linked: false });
      expect(await hub.status()).toEqual({ linked: false });
      expect(calls).toEqual([]);
    }
    expect(await make({ answer: reply(200, page([])) }).hub.status()).toEqual({ linked: true });
  });

  it('المفتاح بالترويسة بس، والمسار والمدخلات متفحّصة قبل ما تروح، https وأصل المخزّن', async () => {
    const { hub, calls } = make({ answer: reply(200, page([videoRow()])) });
    await hub.videos({ status: 'ready,winner', product: 'RDY01', since: '2026-12-01', limit: '50', cursor: 'abc_-=' });
    const c = calls[0];
    const u = new URL(c.url);
    expect(u.origin).toBe('https://buyer.example.test');
    expect(u.pathname).toBe('/api/v1/hub/videos');
    expect(Object.fromEntries(u.searchParams)).toEqual({ status: 'ready,winner', product: 'RDY01', since: '2026-12-01', limit: '50', cursor: 'abc_-=' });
    expect(c.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(c.url).not.toContain(KEY); // أبداً بالرابط
    await hub.testResults({ country: 'SY' });
    expect(new URL(calls[1].url).pathname).toBe('/api/v1/hub/test-results');
  });

  it('مدخل غلط = 400 قبل أي نداء (حقن، نوع، حد، بلد، تاريخ، باراميتر غريب)', async () => {
    const { hub, calls } = make({ answer: reply(200, page([])) });
    const badVideos = [{ status: 'nope' }, { status: 'ready,x' }, { product: 'a b' }, { product: "x'; DROP" }, { since: '2026-13-01' }, { since: 'yesterday' }, { limit: '0' }, { limit: '201' }, { limit: '1.5' }, { cursor: 'a b' }, { cursor: 'x'.repeat(301) }, { country: 'JO' }, { evil: '1' }];
    for (const q of badVideos) await expect(hub.videos(q), JSON.stringify(q)).rejects.toMatchObject({ status: 400 });
    for (const q of [{ country: 'xx' }, { country: 'jo' }, { status: 'ready' }]) await expect(hub.testResults(q), JSON.stringify(q)).rejects.toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });

  it('الصفوف بتنتقّى بقايمة حقول صريحة: الحقل الغريب بيطلع برّا، والتالف بيتشال وبيتعدّ مع skipped عندهم', async () => {
    const rows = [
      videoRow({ extra: 'secret', driveFileId: 'x', notes: 'n' }),
      videoRow({ number: 'bad number!' }),
      videoRow({ status: 'unknown' }),
      videoRow({ productCode: '-lead' }),
      videoRow({ createdAt: 'yesterday' }),
      null,
      'str',
      videoRow({ number: 'RDY01_V002', createdAt: null, updatedAt: null }),
    ];
    const r = await make({ answer: reply(200, page(rows, { skipped: 2, nextCursor: 'next-1' })) }).hub.videos({});
    expect(r.items).toEqual([{ job: 'J1', number: 'RDY01_V001', productCode: 'RDY01', status: 'ready', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z' }, { job: 'J1', number: 'RDY01_V002', productCode: 'RDY01', status: 'ready', createdAt: null, updatedAt: null }]);
    expect(r.skipped).toBe(2 + 6);
    expect(r.nextCursor).toBe('next-1');
    expect(JSON.stringify(r)).not.toMatch(/secret|driveFileId|notes/);
  });

  it('الناقص null مش صفر، والحكم بيمرّ زي ما إجا وللعرض بس، وما بنحسب شي', async () => {
    const rows = [resultRow({ verdict: null, confirmedOrders: null, decidedOn: null }), resultRow({ country: 'SY', verdict: 'succeeded', decidedOn: '2026-12-10', confirmedOrders: 0 }), resultRow({ verdict: 'maybe' }), resultRow({ country: 'Egypt' }), resultRow({ confirmedOrders: -1 }), resultRow({ basis: 'whatever' })];
    const r = await make({ answer: reply(200, page(rows)) }).hub.testResults({});
    expect(r.items.map((i) => [i.country, i.verdict, i.confirmedOrders])).toEqual([['JO', null, null], ['SY', 'succeeded', 0]]); // null ما انقلب صفر، والصفر الحقيقي ضل صفر
    expect(r.displayOnly).toBe(true);
    expect(Object.keys(r.items[0]).sort()).toEqual(['basis', 'confirmedOrders', 'country', 'decidedOn', 'number', 'productCode', 'verdict']);
  });

  it('الباب اللي ما نزل (404) مش عطل؛ والرفض والحد والتحويل والرد الغلط أخطاء واضحة', async () => {
    expect(await make({ answer: reply(404, '') }).hub.videos({})).toEqual({ linked: true, available: false, reason: 'not_ready' });
    expect(await make({ answer: reply(501, '') }).hub.testResults({})).toEqual({ linked: true, available: false, reason: 'not_built' }); // 501 = لسا ما انبنى، مش عطل
    const err = async (answer) => make({ answer }).hub.videos({}).catch((e) => [e.status, e.message]);
    expect(await err(reply(401, ''))).toEqual([502, 'hub_denied']);
    expect(await err(reply(403, ''))).toEqual([502, 'hub_denied']);
    expect(await err(reply(429, ''))).toEqual([502, 'hub_throttled']);
    expect(await err(reply(302, ''))).toEqual([502, 'hub_error']); // تحويل: ما بنتبعو
    expect(await err(reply(500, ''))).toEqual([502, 'hub_error']);
    expect(await err(reply(200, 'not json'))).toEqual([502, 'hub_bad_answer']);
    expect(await err(reply(200, { schema: 'hub-read.v2', items: [] }))).toEqual([502, 'hub_bad_answer']); // نسخة مجهولة
    expect(await err(reply(200, { schema: 'hub-read.v1', items: 'x' }))).toEqual([502, 'hub_bad_answer']);
    const boom = (code) => async () => {
      throw Object.assign(new Error(code), { code });
    };
    expect(await err(boom('mediabuyer_unreachable'))).toEqual([502, 'hub_unreachable']);
    expect(await err(boom('mediabuyer_private_address'))).toEqual([502, 'hub_private_address']);
    expect(await err(boom('mediabuyer_too_big'))).toEqual([502, 'hub_too_big']);
  });

  it('أصل غير المخزّن أو http مرفوض (ما بناخد عنوان من الرد)', async () => {
    const { hub, calls } = make({ values: { 'hub.baseUrl': 'http://buyer.example.test/', 'hub.token': KEY }, answer: reply(200, page([])) });
    await expect(hub.videos({})).rejects.toMatchObject({ message: 'hub_bad_url' });
    expect(calls).toEqual([]);
  });

  it('التخزين المؤقت بحسب الإعداد: ضمن المدة ما في نداء جديد، وبعدها في، و0 = كل مرة', async () => {
    let t = 1_000_000;
    const { hub, calls } = make({ ttl: 300, answer: reply(200, page([videoRow()])), now: () => t });
    await hub.videos({ product: 'RDY01' });
    await hub.videos({ product: 'RDY01' });
    expect(calls.length).toBe(1);
    await hub.videos({ product: 'OTHER' }); // مدخل تاني = مفتاح تاني
    expect(calls.length).toBe(2);
    t += 301_000;
    await hub.videos({ product: 'RDY01' });
    expect(calls.length).toBe(3);
    const none = make({ ttl: 0, answer: reply(200, page([])) });
    await none.hub.videos({});
    await none.hub.videos({});
    expect(none.calls.length).toBe(2);
  });
});

describe('قارئ الميديا باير: تشدّد إضافي', () => {
  it('أكتر من 200 صف = رد غلط، والتواريخ المستحيلة مرفوضة، وskipped الضخم بيتجاهل', async () => {
    const many = Array.from({ length: 201 }, () => videoRow());
    expect(await make({ answer: reply(200, page(many)) }).hub.videos({}).catch((e) => e.message)).toBe('hub_bad_answer');
    const { hub } = make({ answer: reply(200, page([videoRow()], { skipped: 1e300 })) });
    await expect(hub.videos({ since: '2026-02-31' })).rejects.toMatchObject({ status: 400 });
    expect((await hub.videos({})).skipped).toBe(200); // مقصوص بالسقف مش مخفي
    const r = await make({ answer: reply(200, page([resultRow({ decidedOn: '2026-02-31' })])) }).hub.testResults({});
    expect(r.items).toEqual([]); // يوم مستحيل = صف تالف
    expect(r.skipped).toBe(1);
    const long = await make({ answer: reply(200, page([], { generatedAt: `2026-12-13T${'1'.repeat(100)}Z` })) }).hub.videos({});
    expect(long.generatedAt).toBeNull();
  });

  it('الكاش بيتفرّغ لما العنوان أو المفتاح بيتغيّر أو بيتلغى، وجواب 404 بينخزّن', async () => {
    const values = { 'hub.baseUrl': 'https://buyer.example.test/', 'hub.token': KEY };
    let n = 0;
    const get = async () => (n++, reply(200, page([videoRow()])));
    const hub = createHubRead({ vault: vaultOf(values), settings: settingsOf(300), get });
    await hub.videos({});
    await hub.videos({});
    expect(n).toBe(1);
    values['hub.token'] = 'hubkey_zzzzzzzzzzzzzzzzzzzz'; // مفتاح جديد: كاش المفتاح القديم ما بيخدم
    await hub.videos({});
    expect(n).toBe(2);
    delete values['hub.token']; // انلغى: ساكت، وما بيطلع شي من الكاش
    expect(await hub.videos({})).toEqual({ linked: false });
    let m = 0;
    const down = createHubRead({ vault: vaultOf({ 'hub.baseUrl': 'https://buyer.example.test/', 'hub.token': KEY }), settings: settingsOf(300), get: async () => (m++, reply(404, '')) });
    await down.videos({});
    await down.videos({});
    expect(m).toBe(1);
  });

  it('تغيير العنوان بيفرّغ الكاش، وحجم الكاش محدود، ونفس الطلب الشغّال بيتشارك، والمؤشر الغريب خطأ مش «آخر صفحة»', async () => {
    const values = { 'hub.baseUrl': 'https://buyer.example.test/', 'hub.token': KEY };
    let n = 0;
    const get = async () => (n++, reply(200, page([videoRow()])));
    const hub = createHubRead({ vault: vaultOf(values), settings: settingsOf(300), get });
    await hub.videos({});
    values['hub.baseUrl'] = 'https://other.example.test/';
    await hub.videos({});
    expect(n).toBe(2);
    for (let i = 0; i < 80; i++) await hub.videos({ product: `P${i}` }); // أكتر من سقف الكاش
    const before = n;
    await hub.videos({ product: 'P79' });
    expect(n).toBe(before); // الأحدث لسا بالكاش
    await hub.videos({ product: 'P0' });
    expect(n).toBe(before + 1); // الأقدم انطرد: الكاش مش بيكبر للأبد
    // نفس الطلب الشغّال: نداء واحد
    let gate;
    const slow = new Promise((r) => (gate = r));
    let m = 0;
    const hub2 = createHubRead({ vault: vaultOf({ 'hub.baseUrl': 'https://buyer.example.test/', 'hub.token': KEY }), settings: settingsOf(0), get: async () => (m++, await slow, reply(200, page([]))) });
    const a = hub2.videos({});
    const b = hub2.videos({});
    await new Promise((r) => setTimeout(r, 10));
    gate();
    await Promise.all([a, b]);
    expect(m).toBe(1);
    // مؤشر غريب
    const weird = make({ answer: reply(200, page([], { nextCursor: 'has space!' })) });
    await expect(weird.hub.videos({})).rejects.toMatchObject({ message: 'hub_bad_answer' });
    expect((await make({ answer: reply(200, page([], { nextCursor: '' })) }).hub.videos({})).nextCursor).toBeNull();
  });

  it('مفتاح موجود بس ما بينفتح (AUTH_SECRET اتغيّر) = key_unreadable مش «ما انربط» الصامت', async () => {
    const vault = { get: async () => null, state: async () => 'unreadable' };
    const hub = createHubRead({ vault, settings: settingsOf(0), get: async () => reply(200, page([])) });
    expect(await hub.status()).toEqual({ linked: false, reason: 'key_unreadable' });
    expect(await hub.videos({})).toEqual({ linked: false, reason: 'key_unreadable' });
  });
});

describe.skipIf(!DB)('أبواب القراءة بالموقع (/api/hub/*)', () => {
  let pool, server, base, cookie, token, seen;
  const call = async (path, { auth = 'cookie', method = 'GET' } = {}) => {
    const headers = auth === 'cookie' ? { cookie } : auth ? { authorization: `Bearer ${auth}` } : {};
    const r = await fetch(base + path, { method, ...(method === 'GET' ? { headers } : { headers: { ...headers, origin: base, 'content-type': 'application/json' }, body: '{}' }) });
    return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json().catch(() => null) };
  };
  const put = (k, v) => fetch(`${base}/api/vault/${k}`, { method: 'PUT', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) });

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
    const { createAdSync } = await import('../server/adsync.mjs');
    const config = loadConfig({ DATABASE_URL: DB, AUTH_SECRET: 'z'.repeat(40), BCRYPT_COST: '4' });
    pool = dbmod.createPool(DB);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await dbmod.migrate(pool);
    const settings = createSettings({ pool, ttlMs: 0 });
    const auth = createAuth({ pool, config, settings });
    await auth.setOwner(EMAIL, PASSWORD);
    const tokens = createTokens({ pool });
    const links = createLinks({ pool });
    const vault = createVault({ pool, secret: 'z'.repeat(40) });
    const google = { check: async () => ({ files: [] }), rows: async () => [], meta: async () => ({}), tabs: async () => [], invalidate() {} };
    seen = [];
    const hub = createHubRead({
      vault,
      settings,
      get: async (url, headers) => {
        seen.push({ url: String(url), headers });
        return reply(200, page([videoRow()]));
      },
    });
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, google, importer: createImporter({ pool, google, links }), adsync: createAdSync({ pool, vault, settings }), hub });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    token = (await (await fetch(base + '/api/tokens', { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'reader', scopes: ['pieces:read', 'catalog:read'] }) })).json()).token;
  });
  afterAll(async () => {
    await new Promise((r) => server?.close(r));
    await pool?.end();
  });

  it('أحمد بس (جلسة): بلا دخول 401، توكن 403، وبدون مفتاح الميديا باير «ما انربط لسا» بلا نداء', async () => {
    expect((await call('/api/hub/videos', { auth: null })).status).toBe(401);
    expect((await call('/api/hub/videos', { auth: token })).status).toBe(403);
    expect((await call('/api/hub/status', { auth: token })).status).toBe(403);
    const r = await call('/api/hub/videos');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ linked: false });
    expect(r.cache).toBe('no-store');
    expect((await call('/api/hub/status')).body).toEqual({ linked: false });
    expect(seen).toEqual([]);
  });

  it('بعد ما أحمد يحط العنوان والمفتاح: بيقرا، والمدخل الغلط 400، وما بيكتب شي (405)', async () => {
    expect((await put('hub.baseUrl', 'https://buyer.example.test/')).status).toBe(200);
    expect((await put('hub.token', KEY)).status).toBe(200);
    expect((await call('/api/hub/status')).body).toEqual({ linked: true });
    const r = await call('/api/hub/videos?status=ready&limit=10');
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(1);
    expect(seen[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect((await call('/api/hub/videos?status=nope')).status).toBe(400);
    expect((await call('/api/hub/videos?limit=1&limit=2')).status).toBe(400);
    expect((await call('/api/hub/videos', { method: 'POST' })).status).toBe(405);
    expect((await call('/api/hub/test-results?country=xx')).status).toBe(400);
    // المفتاح ما بيطلع بأي رد (الخزنة بتخفي السر)
    const vaultList = JSON.stringify((await call('/api/vault')).body);
    expect(vaultList).not.toContain(KEY);
  });
});
