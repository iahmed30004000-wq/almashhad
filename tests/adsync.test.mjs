// سحب نتائج الإعلانات من باب «أداء الإبداعات» (creative-performance). نداء حقيقي ما في: كله ببديل (get) محقون، والصفوف بشكل عقد الباب (D240).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.mjs';
import { ammanDay, parseAdName, cleanJudge, cleanProduct, cleanRow, isPublicIp, safeLookup, windows } from '../server/adsync.mjs';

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
  it('يوم عمّان: بين 00:00 و03:00 عمّان UTC لسا أمس، وغير هيك نفس اليوم', () => {
    expect(ammanDay(Date.parse('2026-12-11T20:59:00Z'))).toBe('2026-12-11'); // 23:59 عمّان
    expect(ammanDay(Date.parse('2026-12-11T21:00:00Z'))).toBe('2026-12-12'); // 00:00 عمّان
    expect(ammanDay(Date.parse('2026-05-20T10:00:00Z'))).toBe('2026-05-20');
  });
  it('تنظيف الصف: الناقص null بيضل null (مش صفر)، والغلط أو المتناقض أو برا النطاق ما بيدخل', () => {
    const ok = { ad_id: '1203', adset_id: '55', campaign_id: '9', ad_name: ' JO|P1 ', creative_code: 'CR001', country: 'JO', product_code: 'TRF01', date: '2026-05-02', spend_usd: 10.456, meta_spend_usd: 9.9, impressions: 1000, video3s: 300, results: 2, pixel_cost: 5.228, real_cost: 7.84, orders: 5, mature_orders: 4, confirmed: 3, delivered: 3, collected: 2, rate_missing: null };
    expect(cleanRow(ok, '2026-05-01', '2026-05-31')).toMatchObject({ adId: '1203', day: '2026-05-02', name: 'JO|P1', code: 'CR001', spend: 10.46, results: 2, pixel: 5.228, real: 7.84, orders: 5, mature: 4, confirmed: 3, delivered: 3, collected: 2, rate: null });
    const none = cleanRow({ ...ok, spend_usd: null, meta_spend_usd: null, impressions: null, video3s: null, results: null, pixel_cost: null, real_cost: null, creative_code: null, ad_name: null, country: null }, '2026-05-01', '2026-05-31');
    expect(none).toMatchObject({ spend: null, metaSpend: null, impressions: null, video3s: null, results: null, pixel: null, real: null, code: null, name: null, country: null });
    expect(cleanRow({ ...ok, results: 0, pixel_cost: null, real_cost: null }, '2026-05-01', '2026-05-31')).toMatchObject({ results: 0, pixel: null }); // صفر نتائج = صفر، والتكلفة null
    const r = (over) => cleanRow({ ...ok, ...over }, '2026-05-01', '2026-05-31').reason;
    expect(r({ ad_id: '' })).toBe('bad_ad_id');
    expect(r({ ad_id: 'a b' })).toBe('bad_ad_id');
    expect(r({ ad_id: 123 })).toBe('bad_ad_id');
    expect(r({ ad_name: '' })).toBe('bad_name');
    expect(r({ ad_name: 'x'.repeat(301) })).toBe('bad_name');
    expect(r({ ad_name: 'bad\ud800name' })).toBe('bad_name'); // surrogate يتيم: jsonb بيرفضه
    expect(cleanRow({ ...ok, ad_name: 'a\u0000b\u202ec' }, '2026-05-01', '2026-05-31').name).toBe('a b c'); // تحكّم واتجاه نص بينشالوا
    expect(r({ creative_code: 'bad code!' })).toBe('bad_field');
    expect(r({ country: 'jo rdan' })).toBe('bad_field');
    expect(r({ product_code: '!x' })).toBe('bad_field');
    expect(r({ creative_code: '_CR-1.x' })).toBeUndefined(); // شكل الباب: البداية بحرف أو _ . -
    expect(r({ product_code: 'P'.repeat(40) })).toBeUndefined();
    expect(r({ product_code: 'P'.repeat(41) })).toBe('bad_field');
    expect(r({ impressions: 50_000_000 })).toBeUndefined(); // ظهور كبير مقبول، عكس عدّ الطلبات
    expect(r({ date: '2026-02-30' })).toBe('bad_date');
    for (const d of ['2026-13-45', '2026-00-10', '2026-05-00', '2026-5-2', 'x']) expect(r({ date: d }), d).toBe('bad_date');
    expect(r({ date: '2026-06-01' })).toBe('out_of_window');
    expect(r({ spend_usd: -1 })).toBe('bad_spend');
    expect(r({ spend_usd: '10' })).toBe('bad_spend');
    expect(r({ real_cost: 'x' })).toBe('bad_spend');
    expect(r({ orders: 2.5 })).toBe('bad_count');
    expect(r({ orders: null })).toBe('bad_count'); // الطلبات مش اختيارية
    expect(r({ results: -1 })).toBe('bad_count');
    expect(r({ delivered: 9 })).toBe('inconsistent');
    expect(r({ collected: 4 })).toBe('inconsistent');
    expect(r({ confirmed: 5 })).toBe('inconsistent'); // أكتر من الناضجة
    expect(r({ mature_orders: 6 })).toBe('inconsistent');
    expect(r({ rate_missing: 'EGP' })).toBeUndefined();
    expect(r({ rate_missing: 'EGP,TRY' })).toBeUndefined(); // أكتر من عملة بلا سعر
    expect(r({ rate_missing: 5 })).toBe('bad_field');
  });
  it('المنتجات وإعدادات الحكم: الشكل الغلط مرفوض، والناقص null', () => {
    expect(cleanProduct({ product_code: 'TRF01', home_market: 'JO', break_even_usd: 4.5, economics_margin_usd: -1.2, target_order_cost_usd: null, economics_estimated: true })).toEqual({ code: 'TRF01', home: 'JO', breakEven: 4.5, margin: -1.2, target: null, estimated: true });
    expect(cleanProduct({ product_code: 'TRF01' })).toEqual({ code: 'TRF01', home: null, breakEven: null, margin: null, target: null, estimated: null });
    // كلفة مستهدفة أو نقطة تعادل سالبة (هامش المنتج سالب) = واقع، مش تلف
    expect(cleanProduct({ product_code: 'NEG', break_even_usd: -1.5, target_order_cost_usd: -0.3, economics_margin_usd: -2, economics_estimated: false })).toMatchObject({ code: 'NEG', breakEven: -1.5, target: -0.3, margin: -2 });
    const why = [];
    expect(cleanProduct({ product_code: 'A1', economics_estimated: 'yes', home_market: 'x y', break_even_usd: 1e12 }, why)).toBeNull();
    expect(why).toEqual(['home_market', 'break_even_usd', 'economics_estimated']); // أسماء حقول بس
    for (const bad of [null, {}, { product_code: 'x y' }, { product_code: 'A1', economics_estimated: 'yes' }]) expect(cleanProduct(bad), JSON.stringify(bad)).toBeNull();
    expect(cleanJudge({ rules_saved: true, real_cost_factor: 1.5, judge_days: 3, target_cost_usd: null })).toEqual({ rules_saved: true, real_cost_factor: 1.5, judge_days: 3, target_cost_usd: null });
    const big = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${"a".repeat(30)}${i}`, 'x'.repeat(60)]));
    for (const bad of [null, [], { Bad: 1 }, { a: { b: 1 } }, { a: 'x'.repeat(61) }, { a: NaN }, big]) expect(cleanJudge(bad), JSON.stringify(bad)).toBeNull();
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
  const PRODUCTS = [{ product_code: 'TRF01', home_market: 'JO', break_even_usd: 4.5, economics_margin_usd: 3.1, target_order_cost_usd: 2.2, economics_estimated: false }];
  const JUDGE = { rules_saved: true, real_cost_factor: 1.5, judge_days: 3, ignore_first_day: true, target_cost_usd: null };
  // رد الباب: بيرجّع since/until اللي انطلبوا (متل الباب الحقيقي)
  const door = (rows, extra = {}) => (url) => {
    const q = new URL(url).searchParams;
    return { status: 200, text: JSON.stringify({ system: 'mediabuyer', version: 'v1', since: q.get('since'), until: q.get('until'), rows, products: PRODUCTS, judge: JUDGE, ...extra }) };
  };
  let answer = door([]);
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
  const row = (adId, date, o = {}) => ({ ad_id: adId, adset_id: 'as1', campaign_id: 'c1', ad_name: `JO|TRF01|${adId}`, creative_code: null, country: 'JO', product_code: 'TRF01', date, spend_usd: 12.5, meta_spend_usd: 12, impressions: 1000, video3s: 300, results: 2, pixel_cost: 6.25, real_cost: 9.375, orders: 4, mature_orders: 3, confirmed: 2, delivered: 2, collected: 1, rate_missing: null, ...o });
  const sum = (r) => r.stored + r.updated + r.unchanged + r.refused;
  const go = async (days = 14) => {
    const r = await j('POST', '/api/sync/run', { body: { days } });
    expect(r.status).toBe(202);
    return wait(r.body.id);
  };
  const perf = async (adId, day) => (await pool.query('SELECT *, day::text AS d FROM ad_perf WHERE ad_id = $1 AND day = $2', [adId, day])).rows[0];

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

  it('سحبة كاملة: since وuntil صريحين، التوكن بالترويسة بس، الحساب بيسكّر، والربط بكود الإبداع ثم بمعرّف الإعلان', async () => {
    await vault.set('mediabuyer.baseUrl', 'https://mb.example.com/', 'test');
    await vault.set('mediabuyer.token', 'tok_abcdefghijklmnop', 'test');
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('CR100', 'h1'), ('VPX', 'h2')");
    const vx = (await pool.query("SELECT id FROM video WHERE code = 'VPX'")).rows[0].id;
    await pool.query("INSERT INTO video_ad (ad_id, video_id, ad_name, row_hash) VALUES ('ad_77', $1, 'old', 'h')", [vx]);
    answer = door([
      row('A1', '2026-05-18', { creative_code: 'cr100' }), // كود الإبداع (حروف صغيرة/كبيرة ما بتفرق)
      row('A1', '2026-05-19', { creative_code: 'CR100', spend_usd: 20 }),
      row('ad_77', '2026-05-19'), // بمعرّف الإعلان (video_ad)
      row('A3', '2026-05-19', { creative_code: 'CR999' }), // كود ما لإلو فيديو
      row('A3', '2026-05-19'), // مكرر
      row('A4', '2026-05-19', { delivered: 9 }), // متناقض
      row('A5', '2026-01-01'), // برا النطاق
    ]);
    const r = await go();
    expect(r.state).toBe('done');
    expect(r.error).toBeNull();
    expect({ in: r.rows_in, stored: r.stored, refused: r.refused }).toEqual({ in: 7, stored: 4, refused: 3 });
    expect(sum(r)).toBe(r.rows_in);
    expect(r.linked).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://mb.example.com/api/v1/vp/creative-performance?since=2026-05-07&until=2026-05-20');
    expect(calls[0].headers.authorization).toBe('Bearer tok_abcdefghijklmnop');
    expect(calls[0].url).not.toMatch(/tok_/);
    const reasons = (await pool.query('SELECT reason FROM sync_refusal WHERE run_id = $1 ORDER BY row_no', [r.id])).rows.map((x) => x.reason);
    expect(reasons).toEqual(['duplicate', 'inconsistent', 'out_of_window']);
    const t = await j('GET', '/api/sync/video/CR100');
    expect(t.body).toMatchObject({ code: 'CR100', days: 2, orders: 8, results: 4, confirmed: 4, delivered: 4, collected: 2, spend: 32.5 });
    expect((await j('GET', '/api/sync/video/VPX')).body.days).toBe(1);
    const un = await j('GET', '/api/sync/unlinked');
    expect(un.body.ads).toMatchObject([{ adId: 'A3', creativeCode: 'CR999', days: 1 }]);
    // اقتصاديات المنتج وإعدادات الحكم انخزنت كما رجعت
    expect((await pool.query('SELECT product_code, home_market, break_even_usd::float8 AS be, economics_estimated FROM ad_product')).rows).toEqual([{ product_code: 'TRF01', home_market: 'JO', be: 4.5, economics_estimated: false }]);
    expect((await pool.query('SELECT data FROM ad_judge')).rows[0].data).toEqual(JUDGE);
  });

  it('الناقص بيضل null بالقاعدة (مش صفر)، والصفر صفر', async () => {
    answer = door([row('N1', '2026-05-19', { spend_usd: null, meta_spend_usd: null, impressions: null, video3s: null, results: null, pixel_cost: null, real_cost: null }), row('N2', '2026-05-19', { results: 0, pixel_cost: null, real_cost: null })]);
    await go();
    expect(await perf('N1', '2026-05-19')).toMatchObject({ spend: null, meta_spend: null, impressions: null, video3s: null, results: null, pixel_cost: null, real_cost: null });
    expect(await perf('N2', '2026-05-19')).toMatchObject({ results: 0, pixel_cost: null });
  });

  it('سحبة ثانية: ما تغيّر ما بينكتب، وتغيّر رقم = تعدّل، وفيديو بينضاف بعدين بينربط، وتغيّر كود الإبداع بيفكّ الربط ويعيده', async () => {
    answer = door([row('A1', '2026-05-18', { creative_code: 'CR100' }), row('A1', '2026-05-19', { creative_code: 'CR100', spend_usd: 25, delivered: 3 }), row('A3', '2026-05-19', { creative_code: 'CR999' })]);
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('CR999', 'h9')");
    const r = await go();
    expect(r.state).toBe('done');
    expect({ stored: r.stored, updated: r.updated, unchanged: r.unchanged, refused: r.refused }).toEqual({ stored: 0, updated: 2, unchanged: 1, refused: 0 }); // A1 يوم 18 كان 'cr100' والآن 'CR100' (تعدّل) + A1 يوم 19 تغيّر الصرف
    expect((await perf('A1', '2026-05-18')).video_id).toBeTruthy(); // الربط ثابت رغم تغيّر حالة الأحرف
    expect((await j('GET', '/api/sync/unlinked')).body.ads.map((x) => x.adId).sort()).toEqual(['N1', 'N2']); // بس اللي بلا كود ولا ربط (من اختبار الناقص)
    expect((await j('GET', '/api/sync/video/CR100')).body).toMatchObject({ spend: 12.5 + 25, delivered: 5 });
    expect((await j('GET', '/api/sync/video/CR999')).body.days).toBe(1);
    expect((await j('GET', '/api/sync/video/NOPE')).status).toBe(404);
    // الكود تغيّر لفيديو تاني: بيتفكّ ويتربط بالجديد
    answer = door([row('A3', '2026-05-19', { creative_code: 'CR100' })]);
    const r2 = await go();
    expect(r2.updated).toBe(1);
    const a3 = await perf('A3', '2026-05-19');
    const cr100 = (await pool.query("SELECT id FROM video WHERE code = 'CR100'")).rows[0].id;
    expect(a3.video_id).toBe(cr100);
  });

  it('اقتصاديات المنتجات بتتبدّل كاملة (منتج اختفى بينشال) ولو الرد ناقص منتجات أو غلط: السحبة failed بس صفوف الإعلانات بتنكتب قبلها', async () => {
    PRODUCTS.push({ product_code: 'TRF02', home_market: null, break_even_usd: null, economics_margin_usd: null, target_order_cost_usd: null, economics_estimated: null });
    answer = door([row('P1', '2026-05-19')]);
    await go();
    expect((await pool.query('SELECT count(*)::int AS n FROM ad_product')).rows[0].n).toBe(2);
    PRODUCTS.pop();
    await go();
    expect((await pool.query('SELECT count(*)::int AS n FROM ad_product')).rows[0].n).toBe(1);
    const prods = (await pool.query('SELECT product_code FROM ad_product ORDER BY 1')).rows;
    for (const bad of [{ products: undefined }, { products: [{ product_code: 'bad code' }] }, { products: [PRODUCTS[0], PRODUCTS[0]] }, { judge: null }, { judge: { nested: { a: 1 } } }]) {
      answer = door([row('P2', '2026-05-19')], bad);
      const r = await go();
      expect(r.state, JSON.stringify(bad)).toBe('failed');
      expect(r.error).toBe('mediabuyer_bad_answer');
    }
    // الصفوف انكتبت (الأهم) والاقتصاديات القديمة ما انمسّت
    expect((await pool.query('SELECT count(*)::int AS n FROM ad_perf WHERE ad_id = $1', ['P2'])).rows[0].n).toBe(1);
    expect((await pool.query('SELECT product_code FROM ad_product ORDER BY 1')).rows).toEqual(prods);
  });

  it('رد تالف جزئياً: الصفوف تنكتب، السحبة failed، والحدث بيسمّي الحقل المرفوض (بلا قيم)', async () => {
    const bad = { products: [PRODUCTS[0], { ...PRODUCTS[0], product_code: 'Z9', economics_estimated: 'yes' }], judge: { real_cost_factor: 1.2, nested: { a: 1 }, 'Bad Key': 1, note: 'secret words here that are far too long to be a setting value, certainly more than sixty chars' } };
    answer = door([row('DG1', '2026-05-19')], bad);
    const r = await go();
    expect(r.state).toBe('failed');
    expect(r.error).toBe('mediabuyer_bad_answer');
    expect((await pool.query("SELECT count(*)::int AS n FROM ad_perf WHERE ad_id = 'DG1'")).rows[0].n).toBe(1);
    const ev = (await pool.query("SELECT summary FROM events WHERE verb = 'sync.meta_refused' ORDER BY id DESC LIMIT 1")).rows[0].summary;
    expect(ev).toContain('products[1].economics_estimated');
    expect(ev).toContain('judge.nested');
    expect(ev).toContain('judge.bad_key');
    expect(ev).toContain('judge.note');
    expect(ev).not.toContain('Bad Key'); // مفتاح غريب ما بينسخ
    expect(ev).not.toMatch(/yes|secret|words/); // أسماء حقول بس، ما في قيم
  });

  it('اقتصاديات منتج بكلفة وتعادل سالبين: بتنخزّن والسحبة done (قيد القاعدة مخفّف بترحيل 008)', async () => {
    const neg = { product_code: 'NEG1', home_market: 'JO', break_even_usd: -1.5, economics_margin_usd: -2, target_order_cost_usd: -0.25, economics_estimated: true };
    PRODUCTS.push(neg);
    answer = door([row('NG1', '2026-05-19')]);
    const r = await go();
    PRODUCTS.pop();
    expect(r.state).toBe('done');
    expect((await pool.query("SELECT break_even_usd::float8 AS be, target_order_cost_usd::float8 AS tc FROM ad_product WHERE product_code = 'NEG1'")).rows).toEqual([{ be: -1.5, tc: -0.25 }]);
  });

  it('تشخيص الربط: أعداد الصفوف والأكواد وعيّنات الجهتين', async () => {
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('CR500', 'h5') ON CONFLICT DO NOTHING");
    answer = door([row('CS1', '2026-05-19', { creative_code: 'cr500' }), row('CS2', '2026-05-19', { creative_code: 'CR777' }), row('CS3', '2026-05-19', { creative_code: null })]);
    const b = await adsync.codeStats();
    await go();
    const c = await adsync.codeStats();
    expect(c.rows - b.rows).toBe(3);
    expect(c.ads - b.ads).toBe(3);
    expect(c.rowsWithCode - b.rowsWithCode).toBe(2);
    expect(c.distinctCodes - b.distinctCodes).toBe(2);
    expect(c.codesInBank - b.codesInBank).toBe(1); // cr500 = CR500 (الحروف ما بتفرق)
    expect(c.linkedRows - b.linkedRows).toBe(1);
    expect(c.sampleNoMatch.map((x) => x.code)).toContain('CR777');
    expect(c.sampleNoMatch.map((x) => x.code)).not.toContain('CR500');
    expect(c.sampleBank).toContain('CR500');
  });

  it('اسم إعلان أحمد: شكل صارم، غير هيك null', () => {
    expect(parseAdName('PH_Scars_V157_LP1_AS128_C01')).toEqual({ page: 'PH', product: 'Scars', v: 'V157' });
    expect(parseAdName(' AJ_KamaaEye_V189_LP1_AS51_C01 ')).toEqual({ page: 'AJ', product: 'KamaaEye', v: 'V189' });
    for (const bad of ['PH_Scars_V157_LP1_AS128', 'PH_Scars_V157_LP1_AS128_C01_copy', 'PH_Scars_v157_LP1_AS128_C01', 'PH_Scars_V157_LP1_AS128_C01\nx', 'Scars_V157_LP1_AS128_C01', 'PH_Scars_157_LP1_AS128_C01', 'PH_Sc ars_V157_LP1_AS128_C01', 'PH_Scars_VX_LP1_AS128_C01', '', null, 42]) expect(parseAdName(bad), String(bad)).toBeNull();
  });

  it('إعلان بلا creative_code بينربط باسمه (المنتج_Vرقم) بفيديو البنك؛ الباقي بلا ربط وما في تخمين', async () => {
    await pool.query("INSERT INTO product (code, name, kind) VALUES ('Scars', 'Scars', 'exact') ON CONFLICT DO NOTHING");
    const pid = (await pool.query("SELECT id FROM product WHERE lower(code) = 'scars'")).rows[0].id;
    await pool.query("INSERT INTO video (code, product_id, row_hash) VALUES ('V157', $1, 'n1'), ('Scars_V158', NULL, 'n2'), ('V159', NULL, 'n3'), ('Scars_V160', NULL, 'n4a'), ('V160', $1, 'n4b') ON CONFLICT DO NOTHING", [pid]);
    const nm = (v, product = 'Scars') => `PH_${product}_V${v}_LP1_AS1_C01`;
    answer = door([
      row('NM1', '2026-05-19', { creative_code: null, ad_name: nm(157) }), // V157 + منتجه Scars ← ينربط
      row('NM2', '2026-05-19', { creative_code: null, ad_name: nm(158) }), // Scars_V158 بالضبط ← ينربط
      row('NM3', '2026-05-19', { creative_code: null, ad_name: nm(159) }), // V159 بلا منتج للفيديو ← ما بينربط
      row('NM4', '2026-05-19', { creative_code: null, ad_name: nm(160) }), // مطابقين اتنين ← غموض: ما بينربط
      row('NM5', '2026-05-19', { creative_code: null, ad_name: nm(157, 'Ghost') }), // منتج مش معروف ← ما بينربط
      row('NM6', '2026-05-19', { creative_code: null, ad_name: 'weird name' }),
      row('NM7', '2026-05-19', { creative_code: null, ad_name: nm(999) }), // ما في فيديو
      row('NM8', '2026-05-19', { creative_code: 'CR000', ad_name: nm(157) }), // إلو كود: ما بنستعمل الاسم
    ]);
    const r = await go();
    expect(r.state).toBe('done');
    const linked = (await pool.query("SELECT ad_id FROM ad_perf WHERE ad_id LIKE 'NM%' AND video_id IS NOT NULL ORDER BY ad_id")).rows.map((x) => x.ad_id);
    expect(linked).toEqual(['NM1', 'NM2']);
    const st = await adsync.codeStats();
    expect(st.nameAds).toBeGreaterThanOrEqual(6);
    expect(st.sampleUnparsed).toContain('weird name');
    expect(st.nameUnknownProduct).toBeGreaterThanOrEqual(1);
  });

  it('الربط بالاسم: إعلان بكود/مربوط ما بينلمس، اسمين مختلفين = بلا ربط، حروف كبيرة/صغيرة، منتج من ad_product بس، والربط ثابت بعد السحبة الثانية', async () => {
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('Zed_V301', 'z1'), ('zed_v302', 'z2'), ('Quux_V303', 'z3') ON CONFLICT DO NOTHING");
    PRODUCTS.push({ product_code: 'Zed', home_market: 'JO', break_even_usd: 4, economics_margin_usd: 3, target_order_cost_usd: 2, economics_estimated: false });
    const nm = (v, product = 'Zed') => `XX_${product}_V${v}_LP1_AS1_C01`;
    answer = door([
      row('MX1', '2026-05-19', { creative_code: null, ad_name: nm(301) }), // منتج Zed من ad_product بس (مش من جدول product) ← ينربط
      row('MX2', '2026-05-19', { creative_code: null, ad_name: nm(302).replace('Zed', 'ZED') }), // حروف مختلفة بالاسم والكود
      row('MX3', '2026-05-19', { creative_code: null, ad_name: nm(301) }), // نفس الإعلان يوم تاني باسم مختلف
      row('MX3', '2026-05-20', { creative_code: null, ad_name: nm(302) }),
      row('MX4', '2026-05-19', { creative_code: null, ad_name: nm(303, 'Quux') }), // منتج Quux مجهول (مش من ad_product ولا product)
      row('MX5', '2026-05-19', { creative_code: 'CR000', ad_name: nm(301) }), // يوم بكود
      row('MX5', '2026-05-20', { creative_code: null, ad_name: nm(301) }), // ويوم بلا كود: الإعلان إلو كود ← ما بنربطه بالاسم
    ]);
    const r1 = await go();
    PRODUCTS.pop();
    expect(r1.state).toBe('done');
    const linkedOf = async () => (await pool.query("SELECT DISTINCT ad_id FROM ad_perf WHERE ad_id LIKE 'MX%' AND video_id IS NOT NULL ORDER BY ad_id")).rows.map((x) => x.ad_id);
    expect(await linkedOf()).toEqual(['MX1', 'MX2']);
    // سحبة تانية بنفس البيانات: الربط ثابت
    answer = door([row('MX1', '2026-05-19', { creative_code: null, ad_name: nm(301) })]);
    PRODUCTS.push({ product_code: 'Zed', home_market: 'JO', break_even_usd: 4, economics_margin_usd: 3, target_order_cost_usd: 2, economics_estimated: false });
    await go();
    PRODUCTS.pop();
    expect(await linkedOf()).toEqual(['MX1', 'MX2']);
    // لو الإعلان صار إلو كود: بينفك الربط القديم (الكود بيحكم)
    answer = door([row('MX1', '2026-05-19', { creative_code: 'CR001', ad_name: nm(301) })]);
    await go();
    expect((await pool.query("SELECT video_id FROM ad_perf WHERE ad_id = 'MX1' AND day = '2026-05-19'")).rows[0].video_id).toBeNull();
    // تشخيص بأرقام مضبوطة لهالإعلانات (المفتاح مرة وحدة بالعيّنة)
    const st = await adsync.codeStats();
    expect(st.sampleUnparsed ?? []).not.toContain(nm(301));
    expect(new Set(st.sampleNameKeys).size).toBe(st.sampleNameKeys.length);
  });

  it('رد بنطاق غير اللي انطلب = رد غلط', async () => {
    answer = door([row('S1', '2026-05-19')], { since: '2026-01-01' });
    expect((await go()).error).toBe('mediabuyer_bad_answer');
    answer = door([row('S1', '2026-05-19')], { until: '2026-05-21' });
    expect((await go()).error).toBe('mediabuyer_bad_answer');
  });

  it('اليوم بتوقيت عمّان: 22:30 UTC هو اليوم التالي بعمّان، وuntil صريح', async () => {
    calls.length = 0;
    nowMs = Date.parse('2026-05-20T22:30:00Z');
    answer = door([]);
    const r = await go(3);
    expect(r.state).toBe('done');
    expect(calls[0].url).toBe('https://mb.example.com/api/v1/vp/creative-performance?since=2026-05-19&until=2026-05-21');
    expect((await pool.query('SELECT from_day::text AS f, to_day::text AS t FROM sync_run WHERE id = $1', [r.id])).rows[0]).toEqual({ f: '2026-05-19', t: '2026-05-21' });
    nowMs = Date.parse('2026-05-20T10:00:00Z');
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
    for (const [m, p] of [['GET', '/api/sync/runs'], ['GET', '/api/sync/unlinked'], ['POST', '/api/sync/run'], ['GET', '/api/sync/video/CR100']]) expect((await j(m, p, { token: tok, body: m === 'POST' ? {} : undefined })).status, `${m} ${p}`).toBe(403);
    expect((await j('PUT', '/api/settings/sync.lookbackDays', { token: tok, body: { value: 180 } })).status).toBe(403); // إعداد جلسة أحمد بس
    const anon = await fetch(base + '/api/sync/runs');
    expect(anon.status).toBe(401);
  });

  it('قيود القاعدة: سحبة منتهية لازم حسابها يسكّر، وصف ad_perf تالف مرفوض', async () => {
    await expect(pool.query("INSERT INTO sync_run (started_by, state, from_day, to_day, rows_in, stored) VALUES ('t', 'done', '2026-05-01', '2026-05-02', 3, 1)")).rejects.toThrow();
    const ins = (cols, vals) => pool.query(`INSERT INTO ad_perf (ad_id, day, orders, mature_orders, confirmed, delivered, collected, row_hash${cols}) VALUES ('z', '2026-05-01', ${vals.base ?? '1, 1, 1, 1, 0'}, 'h'${vals.extra ?? ''})`);
    await expect(ins('', { base: '1, 1, 1, 2, 0' })).rejects.toThrow(); // مسلّم أكتر من الطلبات
    await expect(ins('', { base: '1, 1, 2, 1, 0' })).rejects.toThrow(); // مؤكد أكتر من الناضج
    await expect(ins(', spend', { extra: ', -1' })).rejects.toThrow();
    await expect(ins(', creative_code', { extra: ", 'bad code'" })).rejects.toThrow();
    await expect(ins(', country', { extra: ", 'jo rdan'" })).rejects.toThrow();
  });

  it('أكتر من نافذة (60 يوم = نداءين)، وفشل النافذة الثانية: الحساب صادق والسحبة failed', async () => {
    await pool.query("DELETE FROM ad_perf; UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    calls.length = 0;
    let n = 0;
    answer = (url) => {
      n++;
      if (n === 2) return { status: 500, text: 'x' };
      return door([row('W1', new URL(url).searchParams.get('since')), row('W1', '2099-01-01')])(url);
    };
    const r = await go(60);
    expect(calls.map((c) => new URL(c.url).searchParams.get('since') + '→' + new URL(c.url).searchParams.get('until'))).toEqual(['2026-03-22→2026-04-21', '2026-04-22→2026-05-20']);
    expect(r.state).toBe('failed');
    expect(r.error).toBe('mediabuyer_error');
    expect({ stored: r.stored, refused: r.refused, rows_in: r.rows_in }).toEqual({ stored: 1, refused: 1, rows_in: 2 }); // اللي انحسم بس
    expect((await pool.query('SELECT count(*)::int AS n FROM ad_perf')).rows[0].n).toBe(1);
  });

  it('التقليم: 35 سحبة بمرفوضات: ما بيفشل بالمفتاح الأجنبي وبيبقى 30', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    answer = door([row('PR1', '2026-05-19', { delivered: 99 })]); // كل سحبة فيها مرفوض
    for (let i = 0; i < 35; i++) await go(1);
    expect((await pool.query('SELECT count(*)::int AS n FROM sync_run')).rows[0].n).toBe(30);
    expect((await pool.query('SELECT count(*)::int AS n FROM sync_refusal r LEFT JOIN sync_run s ON s.id = r.run_id WHERE s.id IS NULL')).rows[0].n).toBe(0);
  });

  it('الربط ثابت بعد أول مرة: صف انربط ما بينتقل لو تغيّر video_ad', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed' WHERE state = 'running'");
    await pool.query("INSERT INTO video (code, row_hash) VALUES ('STB', 's'), ('OTHER', 'o')");
    const [stb, other] = ['STB', 'OTHER'].map((c) => pool.query('SELECT id FROM video WHERE code = $1', [c]));
    const stbId = (await stb).rows[0].id;
    await pool.query("INSERT INTO video_ad (ad_id, video_id, ad_name, row_hash) VALUES ('ad_stb', $1, 'n', 'z')", [stbId]);
    answer = door([row('ad_stb', '2026-05-19')]);
    await go(2);
    expect((await perf('ad_stb', '2026-05-19')).video_id).toBe(stbId);
    await pool.query('UPDATE video_ad SET video_id = $1 WHERE ad_id = $2', [(await other).rows[0].id, 'ad_stb']);
    await go(2);
    expect((await perf('ad_stb', '2026-05-19')).video_id).toBe(stbId);
  });

  it('recover(): سحبة كانت شغّالة وقت الإيقاف بتنعلّم فاشلة', async () => {
    await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now() WHERE state = 'running'");
    await pool.query("INSERT INTO sync_run (started_by, from_day, to_day) VALUES ('t', '2026-05-01', '2026-05-02')");
    await adsync.recover();
    expect((await pool.query("SELECT count(*)::int AS n FROM sync_run WHERE state = 'running'")).rows[0].n).toBe(0);
  });

  it('الترحيل 006 إضافة بس: ad_day القديم ما انلمس، وتراجعه بيشيل الجداول الجديدة بس وبيرجع ينبني', async () => {
    expect((await pool.query("SELECT to_regclass('public.ad_day') AS t")).rows[0].t).toBe('ad_day');
    const { readFile } = await import('node:fs/promises');
    const { migrate } = await import('../server/db.mjs');
    const down = await readFile(new URL('../server/migrations/down/006_ad_perf.sql', import.meta.url), 'utf8');
    await pool.query(down);
    for (const t of ['ad_perf', 'ad_product', 'ad_judge']) expect((await pool.query('SELECT to_regclass($1) AS t', [`public.${t}`])).rows[0].t, t).toBeNull();
    expect((await pool.query("SELECT to_regclass('public.ad_day') AS t, to_regclass('public.sync_run') AS s")).rows[0]).toEqual({ t: 'ad_day', s: 'sync_run' });
    expect(await migrate(pool)).toEqual(['006_ad_perf.sql', '008_ad_product_signed.sql']);
    expect((await pool.query("SELECT to_regclass('public.ad_perf') AS t")).rows[0].t).toBe('ad_perf');
  });
});
