// مرآة الميديا باير: سحب بنك الفيديو ونتائج التيست لكل بلد بالقائمة، upsert بـ(رقم، بلد)، «ما انحكم بهالبلد» ما بينخمّن ولا بينسخ من بلد تاني،
// والبلدان بيانات (إضافة وحذف). الاتصال بالميديا باير مبدّل بمحاكي (ما في شبكة).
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
const reply = (status, body) => ({ status, text: typeof body === 'string' ? body : JSON.stringify(body) });
const page = (items, over = {}) => ({ schema: 'hub-read.v1', generatedAt: '2026-12-13T10:00:00Z', items, nextCursor: '', ...over });
const video = (n, over = {}) => ({ job: `J${n}`, number: `RDY01_V00${n}`, productCode: 'RDY01', status: 'testing', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', ...over });
const result = (n, country, over = {}) => ({ number: `RDY01_V00${n}`, productCode: 'RDY01', country, verdict: 'running', decidedOn: null, basis: 'owner_rule_v2', confirmedOrders: null, ...over });

describe.skipIf(!DB)('مرآة الميديا باير (/api/hub/pull · bank · countries)', () => {
  let pool, server, base, cookie, token, seen, world;
  const call = async (path, { method = 'GET', auth = 'cookie', body } = {}) => {
    const headers = auth === 'cookie' ? { cookie } : auth ? { authorization: `Bearer ${auth}` } : {};
    const r = await fetch(base + path, method === 'GET' ? { headers } : { method, headers: { ...headers, origin: base, 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const link = async () => {
    for (const [k, v] of [['hub.baseUrl', 'https://buyer.example.test/'], ['hub.token', KEY]]) {
      await fetch(`${base}/api/vault/${k}`, { method: 'PUT', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ value: v }) });
    }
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
    const { createVault } = await import('../server/vault.mjs');
    const { createHubMirror } = await import('../server/hubmirror.mjs');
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
    seen = [];
    world = {
      videos: [video(1), video(2)],
      videoPages: null,
      results: { SY: [result(1, 'SY', { verdict: 'succeeded', confirmedOrders: 14, decidedOn: '2026-12-10', basis: 'owner_rule_v2' })], JO: [] },
      fail: {},
    };
    const hub = createHubRead({
      vault,
      settings,
      get: async (url, headers) => {
        const u = new URL(String(url));
        seen.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), headers });
        if (world.delay) await new Promise((r) => setTimeout(r, world.delay)); // بطّأ الرد: عشان طلبين مع بعض يتقابلوا فعلاً
        if (u.pathname.endsWith('/videos')) {
          if (world.fail.videos) return reply(world.fail.videos, {});
          if (world.videoPages) {
            const i = u.searchParams.get('cursor') ? 1 : 0;
            return reply(200, page(world.videoPages[i], { nextCursor: i === 0 ? 'p2' : '' }));
          }
          return reply(200, page(world.videos));
        }
        const c = u.searchParams.get('country');
        if (world.fail[c]) return reply(world.fail[c], {});
        return reply(200, page(world.results[c] ?? []));
      },
    });
    const hubmirror = createHubMirror({ pool, hub, settings });
    server = srvmod.createApp({ auth, pool, settings, tokens, links, vault, hub, hubmirror });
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

  it('أحمد بس (جلسة): بلا دخول 401، توكن 403، والطريقة الغلط 405', async () => {
    for (const [p, m] of [['/api/hub/bank', 'GET'], ['/api/hub/countries', 'GET'], ['/api/hub/pull', 'POST'], ['/api/hub/countries', 'PUT']]) {
      expect((await call(p, { method: m, auth: null })).status, `${m} ${p}`).toBe(401);
      expect((await call(p, { method: m, auth: token })).status, `${m} ${p}`).toBe(403);
    }
    expect((await call('/api/hub/pull')).status).toBe(405);
    expect((await call('/api/hub/bank', { method: 'POST' })).status).toBe(405);
    expect((await call('/api/hub/countries', { method: 'DELETE' })).status).toBe(405);
  });

  it('البلدان بيانات: البداية سوريا والأردن، وبدون مفتاح ما بيتسحب شي ولا بيطلع نداء', async () => {
    expect((await call('/api/hub/countries')).body.countries).toEqual([{ code: 'SY', name: 'سوريا' }, { code: 'JO', name: 'الأردن' }]);
    const r = await call('/api/hub/pull', { method: 'POST' });
    expect(r.body).toEqual({ linked: false, doors: [] });
    expect(seen).toEqual([]);
    const b = (await call('/api/hub/bank')).body;
    expect(b).toMatchObject({ linked: false, source: 'media_buyer', displayOnly: true, items: [], nextCursor: null });
    expect(b.pulls.every((d) => d.tried === false && d.lastOkAt === null)).toBe(true); // «آخر سحبة»: ما صار شي بعد
  });

  it('السحب: بنك الفيديو مرة (بلا بلد) ونتائج التيست لكل بلد بالقائمة، بالمؤشر، والمفتاح بالترويسة', async () => {
    await link();
    world.videoPages = [[video(1)], [video(2)]];
    const r = await call('/api/hub/pull', { method: 'POST' });
    world.videoPages = null;
    expect(r.status).toBe(200);
    expect(r.body.linked).toBe(true);
    expect(r.body.doors.map((d) => [d.kind, d.country, d.ok, d.fetched])).toEqual([['videos', null, true, 2], ['results', 'SY', true, 1], ['results', 'JO', true, 0]]);
    const videosAsked = seen.filter((s) => s.path.endsWith('/videos'));
    expect(videosAsked.map((s) => s.q)).toEqual([{ limit: '200' }, { limit: '200', cursor: 'p2' }]); // ما في بلد على بنك الفيديو
    expect(seen.filter((s) => s.path.endsWith('/test-results')).map((s) => s.q.country)).toEqual(['SY', 'JO']);
    expect(seen.every((s) => s.headers.authorization === `Bearer ${KEY}`)).toBe(true);
  });

  it('بطاقة الفيديو: سطر لكل بلد، «ما انحكم بهالبلد» ما بينسخ من البلد التاني، والناقص null مش صفر', async () => {
    const b = (await call('/api/hub/bank')).body;
    expect(b.linked).toBe(true);
    const v1 = b.items.find((i) => i.number === 'RDY01_V001');
    expect(v1.bankStatus).toBe('testing');
    expect(v1.countries).toEqual([
      { country: 'SY', name: 'سوريا', judged: true, verdict: 'succeeded', confirmedOrders: 14, decidedOn: '2026-12-10', basis: 'owner_rule_v2', pulledAt: expect.any(String) },
      { country: 'JO', name: 'الأردن', judged: false },
    ]);
    const v2 = b.items.find((i) => i.number === 'RDY01_V002');
    expect(v2.countries.map((c) => c.judged)).toEqual([false, false]);
    expect(b.pulls.every((d) => d.ok === true && d.lastOkAt)).toBe(true);
    expect(b.products).toEqual(['RDY01']);
  });

  it('فلتر البلد بيعرض سطر البلد المطلوب بس، وبلد مش بالقائمة 400؛ فلتر المنتج والصفحات بالمؤشر', async () => {
    const jo = (await call('/api/hub/bank?country=JO')).body;
    expect(jo.items.every((i) => i.countries.length === 1 && i.countries[0].country === 'JO' && i.countries[0].judged === false)).toBe(true);
    expect(jo.items).toHaveLength(2); // الفيديو بيضل ظاهر: «جديد بالأردن» حتى لو انحكم بسوريا
    expect((await call('/api/hub/bank?country=LB')).status).toBe(400);
    expect((await call('/api/hub/bank?country=sy')).status).toBe(400);
    expect((await call('/api/hub/bank?product=ZZ9')).body.items).toEqual([]);
    expect((await call('/api/hub/bank?product=bad%20code')).status).toBe(400);
    const p1 = (await call('/api/hub/bank?limit=1')).body;
    expect(p1.items.map((i) => i.number)).toEqual(['RDY01_V001']);
    expect(p1.nextCursor).toBe('RDY01_V001');
    const p2 = (await call(`/api/hub/bank?limit=1&cursor=${p1.nextCursor}`)).body;
    expect(p2.items.map((i) => i.number)).toEqual(['RDY01_V002']);
    expect(p2.nextCursor).toBeNull();
    for (const q of ['limit=0', 'limit=201', 'cursor=a%20b', 'x=1', 'country=SY&country=JO']) expect((await call(`/api/hub/bank?${q}`)).status, q).toBe(400);
  });

  it('upsert بـ(رقم، بلد): سحبة ثانية بتغيّر الصف مش بتكرّره، ونتيجة بلا فيديو بتطلع ببطاقة بدون حالة بنك', async () => {
    world.results.SY = [result(1, 'SY', { verdict: 'failed', confirmedOrders: 2 })];
    world.results.JO = [result(1, 'JO', { verdict: 'new' }), result(9, 'JO', { verdict: 'running' })];
    await call('/api/hub/pull', { method: 'POST' });
    expect((await pool.query("SELECT count(*)::int AS n FROM hub_result WHERE number = 'RDY01_V001'")).rows[0].n).toBe(2);
    const b = (await call('/api/hub/bank')).body;
    const v1 = b.items.find((i) => i.number === 'RDY01_V001');
    expect(v1.countries.map((c) => [c.country, c.verdict, c.confirmedOrders])).toEqual([['SY', 'failed', 2], ['JO', 'new', null]]);
    const v9 = b.items.find((i) => i.number === 'RDY01_V009');
    expect(v9.bankStatus).toBeNull();
    expect(v9.countries[1]).toMatchObject({ judged: true, verdict: 'running' });
  });

  it('باب فشل (501) بيتسجّل بكوده وما بيوقف الباقي، والمرآة بتحافظ على القديم', async () => {
    world.fail.JO = 501;
    const r = await call('/api/hub/pull', { method: 'POST' });
    const jo = r.body.doors.find((d) => d.country === 'JO');
    expect(jo).toMatchObject({ ok: false, error: 'not_built' });
    expect(r.body.doors.find((d) => d.country === 'SY').ok).toBe(true);
    const b = (await call('/api/hub/bank')).body;
    const door = b.pulls.find((d) => d.country === 'JO');
    expect(door).toMatchObject({ ok: false, error: 'not_built' });
    expect(door.lastOkAt).toEqual(expect.any(String)); // آخر سحبة ناجحة لسا معروفة
    expect(b.items.find((i) => i.number === 'RDY01_V001').countries[1].verdict).toBe('new');
    world.fail.JO = 403;
    expect((await call('/api/hub/pull', { method: 'POST' })).body.doors.find((d) => d.country === 'JO').error).toBe('hub_denied');
    delete world.fail.JO;
  });

  it('تعديل قائمة البلدان: إضافة بلد = بيتسحب، حذف بلد = ما بيتسحب ولا بيظهر؛ المدخل الغلط 400', async () => {
    const put = (countries) => call('/api/hub/countries', { method: 'PUT', body: { countries } });
    for (const bad of [[], [{ code: 'sy', name: 'x' }], [{ code: 'SYR', name: 'x' }], [{ code: 'SY', name: '' }], [{ code: 'SY', name: 'a' }, { code: 'SY', name: 'b' }], [{ code: 'SY', name: 'a‮b' }], [{ code: 'SY', name: 'ا'.repeat(41) }], 'x', null]) {
      expect((await put(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await call('/api/hub/countries', { method: 'PUT', body: {} })).status).toBe(400);
    const ok = await put([{ code: 'SY', name: 'سوريا' }, { code: 'JO', name: 'الأردن' }, { code: 'LB', name: ' لبنان ' }]);
    expect(ok.body.countries.map((c) => c.name)).toEqual(['سوريا', 'الأردن', 'لبنان']);
    seen.length = 0;
    await call('/api/hub/pull', { method: 'POST' });
    expect(seen.filter((s) => s.path.endsWith('/test-results')).map((s) => s.q.country)).toEqual(['SY', 'JO', 'LB']);
    expect((await call('/api/hub/bank')).body.items[0].countries.map((c) => c.country)).toEqual(['SY', 'JO', 'LB']);
    await put([{ code: 'SY', name: 'سوريا' }]);
    seen.length = 0;
    await call('/api/hub/pull', { method: 'POST' });
    expect(seen.filter((s) => s.path.endsWith('/test-results')).map((s) => s.q.country)).toEqual(['SY']);
    const b = (await call('/api/hub/bank')).body;
    expect(b.items[0].countries.map((c) => c.country)).toEqual(['SY']);
    expect(b.pulls.map((d) => d.country)).toEqual([null, 'SY']);
    expect((await call('/api/hub/bank?country=JO')).status).toBe(400); // بلد انحذف من القائمة
  });

  it('رقم مكرر بنفس الصفحة ما بيكسر السحبة (الأخير بيغلب)، وصف بلد غير المطلوب بيتعدّ بالمتخطّى', async () => {
    world.videos = [video(1), video(1, { status: 'winner' }), video(2)];
    world.results = { SY: [result(1, 'SY', { verdict: 'succeeded' }), result(1, 'SY', { verdict: 'failed' }), result(2, 'JO')], JO: [] };
    const r = await call('/api/hub/pull', { method: 'POST' });
    expect(r.body.doors.every((d) => d.ok || d.error === null)).toBe(true);
    const sy = r.body.doors.find((d) => d.country === 'SY');
    expect(sy.skipped).toBeGreaterThanOrEqual(1); // صف JO جاء تحت SY
    const b = (await call('/api/hub/bank?country=SY')).body;
    const one = b.items.find((i) => i.number === 'RDY01_V001');
    expect(one.bankStatus).toBe('winner');
    expect(one.countries[0].verdict).toBe('failed');
    expect(b.items.find((i) => i.number === 'RDY01_V002').countries[0].judged).toBe(false); // صف JO ما انخزّن تحت SY
    world.videos = [video(1), video(2)];
    world.results = { SY: [result(1, 'SY', { verdict: 'succeeded', confirmedOrders: 14 })], JO: [] };
  });

  it('طلبين «اسحب هلق» مع بعض بيتشاركوا سحبة وحدة', async () => {
    seen.length = 0;
    world.delay = 150; // تقني: مللي ثانية
    const [a, b] = await Promise.all([call('/api/hub/pull', { method: 'POST' }), call('/api/hub/pull', { method: 'POST' })]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    world.delay = 0;
    expect(seen.filter((s) => s.path.endsWith('/videos')).length).toBe(1);
  });

  it('السقف hub.pullMaxPages: ناقصة، والسحبة الجاية بتكمّل من المؤشر مش من الأول', async () => {
    const { createSettings } = await import('../server/settings.mjs');
    const settings = createSettings({ pool, ttlMs: 0 });
    await settings.set('hub.pullMaxPages', 1, 'test');
    world.videoPages = [[video(1)], [video(2)]];
    seen.length = 0;
    const first = await call('/api/hub/pull', { method: 'POST' });
    expect(first.body.doors[0]).toMatchObject({ kind: 'videos', ok: true, error: 'partial', fetched: 1 });
    expect(seen.filter((s) => s.path.endsWith('/videos')).map((s) => s.q.cursor)).toEqual([undefined]);
    seen.length = 0;
    const second = await call('/api/hub/pull', { method: 'POST' });
    expect(seen.filter((s) => s.path.endsWith('/videos')).map((s) => s.q.cursor)).toEqual(['p2']); // كمّل من وين وقف
    expect(second.body.doors[0]).toMatchObject({ ok: true, error: null });
    world.videoPages = null;
    await settings.set('hub.pullMaxPages', 25, 'test');
  });

  it('رفض أو تقييد من الميديا باير بيوقف باقي الأبواب بنفس الكود (ما بنضل نطرق)', async () => {
    world.fail.videos = 429;
    seen.length = 0;
    const r = await call('/api/hub/pull', { method: 'POST' });
    delete world.fail.videos;
    expect(r.body.doors.map((d) => [d.kind, d.ok, d.error])).toEqual([['videos', false, 'hub_throttled'], ['results', false, 'hub_throttled']]);
    expect(seen.filter((s) => s.path.endsWith('/test-results'))).toEqual([]);
    await call('/api/hub/pull', { method: 'POST' }); // وبعدها ترجع تشتغل
  });

  it('فيديو نتيجته بس ببلد انحذف من القائمة ما بيظهر ببطاقة ولا بالمنتجات؛ ومنتج بنك الفيديو بيغلب', async () => {
    await pool.query("INSERT INTO hub_result (number, country, product_code, verdict, pulled_at) VALUES ('GONE01_V001', 'LB', 'GONE01', 'new', now()), ('RDY01_V001', 'LB', 'OTHER9', 'new', now()) ON CONFLICT DO NOTHING");
    const b = (await call('/api/hub/bank')).body;
    expect(b.items.some((i) => i.number === 'GONE01_V001')).toBe(false);
    expect(b.products).not.toContain('GONE01');
    expect(b.products).not.toContain('OTHER9');
    await pool.query("DELETE FROM hub_result WHERE country = 'LB'");
  });

  it('سجل السحبات ما بيكبر للأبد: بنحتفظ بآخر صفوف الباب وآخر ناجحة', async () => {
    for (let i = 0; i < 40; i += 1) await call('/api/hub/pull', { method: 'POST' });
    const n = (await pool.query("SELECT count(*)::int AS n FROM hub_pull WHERE kind = 'videos'")).rows[0].n;
    expect(n).toBeLessThanOrEqual(30);
  }, 30000); // تقني: 40 سحبة ورا بعض

  it('السحب التلقائي: hub.pullHours = 0 ما بيسحب، ووقت آخر سحبة بيحكم', async () => {
    const { createSettings } = await import('../server/settings.mjs');
    const { createHubMirror } = await import('../server/hubmirror.mjs');
    const settings = createSettings({ pool, ttlMs: 0 });
    const fake = { calls: 0, status: async () => ({ linked: false }) };
    const spy = { ...fake, status: async () => { fake.calls += 1; return { linked: false }; } };
    const m = createHubMirror({ pool, hub: spy, settings });
    await settings.set('hub.pullHours', 0, 'test');
    expect(await m.autoPull()).toBeNull();
    expect(fake.calls).toBe(0);
    await settings.set('hub.pullHours', 24, 'test');
    await m.autoPull(); // آخر سحبة قريبة: ما بيسحب
    expect(fake.calls).toBe(0);
    await pool.query("UPDATE hub_pull SET at = now() - interval '2 days'");
    await m.autoPull();
    expect(fake.calls).toBe(1);
  });
});
