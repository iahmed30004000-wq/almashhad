// سحب نتائج الإعلانات اليومية من الميديا باير: باب «أداء الإبداعات» GET /api/v1/vp/creative-performance (D240، توكن vp:read).
// صف لكل إعلان لكل يوم، لكل إعلان مش بس المربوط بسكربت استوديو. قراءة بس، وكل رقم بيجي جاهز (ما بنحسب شي هون): الناقص null مش صفر.
// كل صف داخل = انخزن + تعدّل + ما تغيّر + انرفض. الربط بالفيديو: كود الإبداع = كود الفيديو، أو معرّف الإعلان بجدول video_ad. غير هيك بلا ربط وبينعرض بقائمته؛ ما بنخمّن.
// حدود الباب والتواريخ بتوقيت عمّان: هيك بيحسب الميديا باير يوم الطلب (عقد الباب، مش تفضيل للمالك).
import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { recordEvent } from './events.mjs';

const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const err = (code, extra) => Object.assign(new Error(code), { code, ...extra });
const DOOR_PATH = '/api/v1/vp/creative-performance';
const DOOR_ZONE = 'Asia/Amman'; // تقني: يوم الطلب عند الميديا باير بتوقيت عمّان (عقد الباب): since وuntil لازم يكونوا بنفس اليوم
const DOOR_MAX_DAYS = 31; // تقني: أقصى نطاق بالطلب الواحد عند الباب (عقد الميديا باير)
const DAY_MS = 86_400_000; // وحدة: مللي ثانية باليوم
const CALL_TIMEOUT_MS = 20_000; // تقني: مهلة خمول السوكيت
const TOTAL_TIMEOUT_MS = 60_000; // تقني: مهلة كلية للنداء الواحد
const MAX_BYTES = 32 * 1024 * 1024; // تقني: أقصى حجم رد مقبول (الصف نحو 450 بايت × MAX_ROWS)
const MAX_ROWS = 40_000; // تقني: أقصى صفوف بالنداء الواحد
const MAX_CHUNKS = 6; // تقني: أقصى عدد نداءات بالسحبة (6 × 31 يوم)
const KEEP_RUNS = 30; // تقني: كم سحبة بنحتفظ بسجلها
const STALE_RUN_MS = 60 * 60 * 1000; // تقني: سحبة عالقة أكتر من ساعة بتنحسب فاشلة (أكبر بوضوح من 6 نداءات × المهلة الكلية)
const LIST_MAX = 200; // تقني: أقصى صفوف بقوائم الشاشة
const LINK_BATCH = 100; // تقني: أسماء إعلانات بكل دفعة ربط (كل استعلام لازم يخلص بثواني قليلة)
const WRITE_CHUNK = 500; // تقني: حجم دفعة الكتابة
const NAME_MAX = 300; // تقني: أقصى طول اسم إعلان
const PRODUCTS_MAX = 500; // تقني: أقصى منتجات بالرد
const META_PROBLEMS_SHOWN = 20; // تقني: كم سبب رفض بنسجّل بالحدث
const META_PROBLEMS_CHARS = 400; // تقني: أقصى طول نص الحدث
const NAME_SCAN_MAX = 20000; // تقني: أقصى إعلانات بلا كود بيفحصها التشخيص
const CODE_SAMPLE = 8; // تقني: كم كود بعيّنة التشخيص
const JUDGE_KEYS_MAX = 40; // تقني: أقصى مفاتيح بإعدادات الحكم
const JUDGE_MAX_JSON = 3000; // تقني: أقصى حجم إعدادات الحكم (قيد القاعدة 4000)
const SPEND_MAX = 1e9; // تقني: سقف منطقي للصرف اليومي لإعلان (فوقه الصف مرفوض)
const COUNT_MAX = 1e7; // تقني: سقف منطقي للطلبات اليومية
const IMPRESSIONS_MAX = 2_147_483_647; // تقني: أقصى ظهور باليوم (حد عمود integer)
const REFUSAL_CAP = 2000; // تقني: أقصى مرفوضات منخزّنة للسحبة
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_.-]{1,64}$/;
// نفس شكل الرموز عند الباب (safeCode): حروف وأرقام ونقطة وشرطتين، لحد 40
const CODE = /^[A-Za-z0-9_.-]{1,40}$/;
const PCODE = CODE;
const COUNTRY = CODE;
const RATE = /^[A-Za-z0-9_.,-]{1,40}$/; // عملات بلا سعر مفصولة بفاصلة (EGP,TRY)
const JKEY = /^[a-z][a-z0-9_]{0,59}$/;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const ammanFmt = new Intl.DateTimeFormat('en-CA', { timeZone: DOOR_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** تاريخ اليوم بتوقيت عمّان (YYYY-MM-DD): بين 00:00 و03:00 عمّان UTC لسا أمس، فما بنستعمل UTC. */
export const ammanDay = (ms) => ammanFmt.format(new Date(ms));
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);

// نطاقات ما بنتصل فيها: صفر، خاص، loopback، CGNAT، link-local، معزول، توثيق، multicast وما بعده، وأشكال IPv6 المقابلة.
// BlockList بيفهم الصيغ كلها (مضغوطة، mapped بالنقط أو بالهيكس) لأنه بيحلّل العنوان لبايتات، مش مقارنة نص.
const blocked = new net.BlockList();
for (const c of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']) {
  const [base, bits] = c.split('/');
  blocked.addSubnet(base, Number(bits), 'ipv4');
}
for (const c of ['::/128', '::1/128', '::/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001:db8::/32', '2002::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8']) {
  const [base, bits] = c.split('/');
  blocked.addSubnet(base, Number(bits), 'ipv6');
}

/** عنوان عام فقط: ما بنسمح بداخلي/خاص/loopback/link-local/CGNAT/معزول بأي صيغة. */
export function isPublicIp(ip) {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return !blocked.check(ip, 'ipv6');
  return false;
}

/** lookup بيستعمله الاتصال نفسه: الفحص وقت الاتصال (مش قبله) فما في مجال لتبديل الـDNS بين الفحص والاتصال. */
export function safeLookup(hostname, options, cb) {
  dnsLookup(hostname, { ...options, all: true, verbatim: true }, (e, addrs) => {
    if (e) return cb(e);
    const bad = addrs.find((a) => !isPublicIp(a.address));
    if (bad || !addrs.length) return cb(err('mediabuyer_private_address'));
    if (options?.all) return cb(null, addrs);
    return cb(null, addrs[0].address, addrs[0].family);
  });
}

/** النداء الفعلي: https بس، بلا تحويلات، بمهلة وحد حجم. الاختبارات بتحقن بديل عنه (get). */
export function httpsGet(url, headers) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublicIp(host)) return reject(err('mediabuyer_private_address')); // العنوان الحرفي بيتخطى lookup
    const total = setTimeout(() => req.destroy(err('mediabuyer_unreachable')), TOTAL_TIMEOUT_MS); // مهلة كلية (مش خمول بس)
    const req = https.get(url, { headers, lookup: safeLookup, timeout: CALL_TIMEOUT_MS }, (res) => {
      if (Number(res.headers['content-length']) > MAX_BYTES) {
        req.destroy(err('mediabuyer_too_big'));
        return;
      }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > MAX_BYTES) {
          req.destroy(err('mediabuyer_too_big'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        clearTimeout(total);
        resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', (e) => clearTimeout(total) || reject(e));
    });
    req.on('timeout', () => req.destroy(err('mediabuyer_unreachable')));
    req.on('error', (e) => clearTimeout(total) || reject(e?.code?.startsWith?.('mediabuyer_') ? e : err(e?.code === 'mediabuyer_private_address' ? 'mediabuyer_private_address' : 'mediabuyer_unreachable')));
  });
}

/** نطاقات ≤31 يوم من from إلى to (شاملين). */
export function windows(from, to) {
  const out = [];
  for (let s = dayMs(from); s <= dayMs(to); s += DOOR_MAX_DAYS * DAY_MS) out.push([dayOf(s), dayOf(Math.min(s + (DOOR_MAX_DAYS - 1) * DAY_MS, dayMs(to)))]);
  return out;
}

const int = (v) => (Number.isInteger(v) && v >= 0 && v <= COUNT_MAX ? v : undefined);
const idOrNull = (v, re) => (v === null || v === undefined ? null : typeof v === 'string' && re.test(v) ? v : undefined);
// حقل اختياري: null (ما في) أو قيمة صالحة؛ undefined = تالف
const optNum = (v, max) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
// حقل اختياري مقبول سالب كمان (كلفة طلب مستهدفة أو نقطة تعادل ممكن تطلع سالبة لمنتج هامشه سالب)
const optSigned = (v, max) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : undefined);
const optInt = (v, max = COUNT_MAX) => (v === null || v === undefined ? null : Number.isInteger(v) && v >= 0 && v <= max ? v : undefined);
const cents = (v) => Math.round(v * 100) / 100; // تقني: منزلتين عشريتين (سنت)
const fourth = (v) => Math.round(v * 10000) / 10000; // تقني: 4 منازل للتكلفة

// اسم إعلان أحمد: {الصفحة}_{المنتج}_V{nnn}_LP{n}_AS{nn}_C{nn} (مثل PH_Scars_V157_LP1_AS128_C01). صارم: غير هالشكل بالحرف = null، ما في تخمين.
// أطوال الحقول هون حدود تقنية للشكل (مش أرقام عمل)؛ لو الاسم تغيّر شكله بيتعدّل هالسطر.
const AD_NAME = /^([A-Za-z0-9]{1,12})_([A-Za-z0-9]{1,30})_(V\d{1,4})_LP\d{1,3}_AS\d{1,4}_C\d{1,3}$/;
export function parseAdName(name) {
  const m = typeof name === 'string' ? AD_NAME.exec(name.trim()) : null;
  return m ? { page: m[1], product: m[2], v: m[3] } : null; // تقني: فهارس مجموعات الريجكس، مش أرقام عمل
}

/** صف الباب → صف نظيف، أو { reason }. الناقص (null) بيضل null؛ ما بنحوّله لصفر. */
export function cleanRow(r, from, to) {
  if (!r || typeof r !== 'object') return { reason: 'bad_row' };
  if (typeof r.ad_id !== 'string' || !ID.test(r.ad_id)) return { reason: 'bad_ad_id' };
  if (typeof r.date !== 'string' || !DAY.test(r.date) || Number.isNaN(dayMs(r.date)) || dayOf(dayMs(r.date)) !== r.date) return { reason: 'bad_date' };
  if (r.date < from || r.date > to) return { reason: 'out_of_window' };
  const adset = idOrNull(r.adset_id, ID);
  const campaign = idOrNull(r.campaign_id, ID);
  const code = idOrNull(r.creative_code, CODE);
  const country = idOrNull(r.country, COUNTRY);
  const product = idOrNull(r.product_code, PCODE);
  if ([adset, campaign, code, country, product].includes(undefined)) return { reason: 'bad_field' };
  let name = null;
  if (r.ad_name !== null && r.ad_name !== undefined) {
    // الاسم نص حر من الباب (مش موثوق): بنشيل التحكّم واتجاه النص، وبنرفض نص تالف (surrogate يتيم) لأن jsonb بيرفضه
    name = typeof r.ad_name === 'string' ? r.ad_name.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim() : '';
    if (!name || name.length > NAME_MAX || !name.isWellFormed()) return { reason: 'bad_name' };
  }
  const spend = optNum(r.spend_usd, SPEND_MAX);
  const metaSpend = optNum(r.meta_spend_usd, SPEND_MAX);
  const pixel = optNum(r.pixel_cost, SPEND_MAX);
  const real = optNum(r.real_cost, SPEND_MAX);
  if ([spend, metaSpend, pixel, real].includes(undefined)) return { reason: 'bad_spend' };
  const impressions = optInt(r.impressions, IMPRESSIONS_MAX);
  const video3s = optInt(r.video3s, IMPRESSIONS_MAX);
  const results = optInt(r.results);
  const orders = int(r.orders);
  const mature = int(r.mature_orders);
  const confirmed = int(r.confirmed);
  const delivered = int(r.delivered);
  const collected = int(r.collected);
  if ([impressions, video3s, results, orders, mature, confirmed, delivered, collected].includes(undefined)) return { reason: 'bad_count' };
  if (mature > orders || confirmed > mature || delivered > orders || collected > delivered) return { reason: 'inconsistent' };
  let rate = null;
  if (r.rate_missing !== null && r.rate_missing !== undefined) {
    if (typeof r.rate_missing !== 'string' || !RATE.test(r.rate_missing)) return { reason: 'bad_field' };
    rate = r.rate_missing;
  }
  return {
    adId: r.ad_id, day: r.date, adsetId: adset, campaignId: campaign, name, code, country, product,
    spend: spend === null ? null : cents(spend), metaSpend: metaSpend === null ? null : cents(metaSpend), impressions, video3s, results,
    pixel: pixel === null ? null : fourth(pixel), real: real === null ? null : fourth(real),
    orders, mature, confirmed, delivered, collected, rate,
  };
}

const hashOf = (c) => createHash('sha256').update(JSON.stringify([c.adsetId, c.campaignId, c.name, c.code, c.country, c.product, c.spend, c.metaSpend, c.impressions, c.video3s, c.results, c.pixel, c.real, c.orders, c.mature, c.confirmed, c.delivered, c.collected, c.rate])).digest('hex');

/** منتجات الباب: كل صف بحقوله المعروفة؛ تالف = null (الرد كله بيتعامل معه كرد تالف). */
export function cleanProduct(p, why = []) {
  if (!p || typeof p !== 'object') {
    why.push('shape');
    return null;
  }
  if (typeof p.product_code !== 'string' || !PCODE.test(p.product_code)) {
    why.push('product_code');
    return null;
  }
  const f = {
    home_market: idOrNull(p.home_market, COUNTRY),
    break_even_usd: optSigned(p.break_even_usd, SPEND_MAX),
    target_order_cost_usd: optSigned(p.target_order_cost_usd, SPEND_MAX),
    economics_margin_usd: optSigned(p.economics_margin_usd, SPEND_MAX),
    economics_estimated: p.economics_estimated === null || p.economics_estimated === undefined ? null : typeof p.economics_estimated === 'boolean' ? p.economics_estimated : undefined,
  };
  const bad = Object.keys(f).filter((k) => f[k] === undefined);
  why.push(...bad); // أسماء الحقول بس، ما في قيم
  if (bad.length) return null;
  return { code: p.product_code, home: f.home_market, breakEven: f.break_even_usd, margin: f.economics_margin_usd, target: f.target_order_cost_usd, estimated: f.economics_estimated };
}

/** إعدادات الحكم: كائن مسطّح (أرقام/صح-غلط/null/نص قصير) بمفاتيح معروفة الشكل. غير هيك null. */
export function cleanJudge(j, why = []) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) {
    why.push('shape');
    return null;
  }
  const keys = Object.keys(j);
  if (keys.length > JUDGE_KEYS_MAX) {
    why.push('too_many_keys');
    return null;
  }
  const out = {};
  let ok = true;
  for (const k of keys) {
    const v = j[k];
    if (!JKEY.test(k)) {
      why.push('bad_key');
      ok = false;
    } else if (!(v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 60))) { // تقني: أقصى طول نص بالإعداد
      why.push(k);
      ok = false;
    } else out[k] = v;
  }
  if (!ok) return null;
  if (JSON.stringify(out).length > JUDGE_MAX_JSON) {
    why.push('too_big');
    return null;
  }
  return out;
}

export function createAdSync({ pool, vault, settings, get = httpsGet, now = () => Date.now() }) {
  const inflight = new Set();

  async function door() {
    const base = await vault.get('mediabuyer.baseUrl');
    const token = await vault.get('mediabuyer.token');
    if (!base || !token) {
      const unreadable = (await vault.state?.('mediabuyer.baseUrl')) === 'unreadable' || (await vault.state?.('mediabuyer.token')) === 'unreadable';
      throw err(unreadable ? 'mediabuyer_key_unreadable' : 'mediabuyer_key_missing');
    }
    return { base, token };
  }

  async function pull({ base, token }, from, to) {
    const url = new URL(`${DOOR_PATH}?since=${from}&until=${to}`, base);
    if (url.protocol !== 'https:' || url.origin + '/' !== base) throw err('mediabuyer_bad_url'); // الأصل لازم يبقى نفس المخزّن
    let res;
    try {
      res = await get(url, { authorization: `Bearer ${token}`, accept: 'application/json' });
    } catch (e) {
      throw err(e?.code && String(e.code).startsWith('mediabuyer_') ? e.code : 'mediabuyer_unreachable');
    }
    if (res.status === 401 || res.status === 403) throw err('mediabuyer_denied', { status: res.status });
    if (res.status !== 200) throw err('mediabuyer_error', { status: res.status });
    let j;
    try {
      j = JSON.parse(res.text);
    } catch {
      throw err('mediabuyer_bad_answer');
    }
    if (!j || !Array.isArray(j.rows)) throw err('mediabuyer_bad_answer');
    if (j.since !== from || j.until !== to) throw err('mediabuyer_bad_answer'); // الباب بيرجّع النطاق اللي طلبناه؛ غيره = رد غلط
    if (j.rows.length > MAX_ROWS) throw err('too_many_rows');
    // اقتصاديات المنتجات وإعدادات الحكم تالفة = السحبة failed، بس صفوف الإعلانات (الأهم) بتنكتب قبلها
    // أي جزء انرفض بينسجّل اسمه (مش قيمته) بحدث sync.meta_refused ليتشخّص
    const problems = [];
    let products = null;
    if (!Array.isArray(j.products)) problems.push('products:not_array');
    else if (j.products.length > PRODUCTS_MAX) problems.push('products:too_many');
    else {
      products = j.products.map((p, i) => {
        const why = [];
        const out = cleanProduct(p, why);
        for (const w of why) problems.push(`products[${i}].${w}`);
        return out;
      });
      const seen = new Set();
      for (const x of products) {
        if (!x) continue;
        if (seen.has(x.code)) problems.push(`products:duplicate ${x.code}`);
        seen.add(x.code);
      }
    }
    const jw = [];
    const judge = cleanJudge(j.judge, jw);
    for (const w of jw) problems.push(`judge.${w}`);
    const metaOk = products && judge && !problems.length;
    return { rows: j.rows, meta: metaOk ? { products, judge } : null, problems };
  }

  /**
   * (3) إعلان بلا creative_code: نقرا {المنتج}_V{nnn} من اسمه (شكل صارم، والمنتج من القائمة المعروفة: ad_product وproduct) ونطابق فيديو البنك:
   * كود الفيديو = «المنتج_Vnnn» بالضبط، أو «Vnnn» وفيديوه منتجه نفس المنتج. أكتر من فيديو مطابق أو اسمين مختلفين للإعلان = ما بنربط.
   */
  async function linkByName(db, ids, known) {
    // إعلان إلو يوم بكود إبداع أو يوم مربوط ما بنلمسه بالاسم (الكود أقوى، وما بنوزّع الإعلان على فيديوهين)
    const rows = (await db.query('SELECT ad_id, array_agg(DISTINCT ad_name) AS names FROM ad_perf d WHERE video_id IS NULL AND creative_code IS NULL AND ad_name IS NOT NULL AND ad_id = ANY($1) AND NOT EXISTS (SELECT 1 FROM ad_perf x WHERE x.ad_id = d.ad_id AND (x.creative_code IS NOT NULL OR x.video_id IS NOT NULL)) GROUP BY ad_id', [ids])).rows;
    if (!rows.length) return 0;
    const keyOf = new Map();
    for (const r of rows) {
      const parsed = [...new Set(r.names.map((n) => parseAdName(n)).filter(Boolean).map((p) => `${p.product.toLowerCase()}|${p.v.toLowerCase()}`))];
      if (parsed.length === 1 && r.names.every((n) => parseAdName(n))) keyOf.set(r.ad_id, parsed[0]);
    }
    if (!keyOf.size) return 0;
    const wanted = new Map([...keyOf].filter(([, k]) => known.has(k.split('|')[0])));
    if (!wanted.size) return 0;
    const codes = new Set();
    for (const k of wanted.values()) {
      const [p, v] = k.split('|');
      codes.add(`${p}_${v}`);
      codes.add(v);
    }
    const vids = (await db.query('SELECT v.id, lower(v.code) AS code, lower(p.code) AS pcode FROM video v LEFT JOIN product p ON p.id = v.product_id WHERE lower(v.code) = ANY($1)', [[...codes]])).rows;
    const ads = [];
    const vidIds = [];
    for (const [adId, k] of wanted) {
      const [p, v] = k.split('|');
      const hit = vids.filter((x) => x.code === `${p}_${v}` || (x.code === v && x.pcode === p));
      if (hit.length !== 1) continue; // ما في أو أكتر من واحد: ما بنخمّن
      ads.push(adId);
      vidIds.push(hit[0].id);
    }
    if (!ads.length) return 0;
    return (await db.query('UPDATE ad_perf d SET video_id = x.vid FROM unnest($1::text[], $2::uuid[]) AS x(ad, vid) WHERE d.ad_id = x.ad AND d.video_id IS NULL AND d.creative_code IS NULL', [ads, vidIds])).rowCount ?? 0;
  }

  /** ربط الصفوف اللي بلا فيديو، بدفعات من معرّفات الإعلانات: (1) كود الإبداع = كود الفيديو، (2) معرّف الإعلان بجدول video_ad. غير هيك بلا ربط. */
  async function link(db) {
    let total = 0;
    let after = '';
    const known = new Set((await db.query('SELECT lower(product_code) AS c FROM ad_product UNION SELECT lower(code) FROM product')).rows.map((r) => r.c)); // مرة وحدة لكل ربط
    for (;;) {
      const ids = (await db.query('SELECT DISTINCT ad_id FROM ad_perf WHERE video_id IS NULL AND ad_id > $1 ORDER BY ad_id LIMIT $2', [after, LINK_BATCH])).rows.map((r) => r.ad_id);
      if (!ids.length) return total;
      after = ids.at(-1);
      const a = await db.query('UPDATE ad_perf d SET video_id = v.id FROM video v WHERE d.video_id IS NULL AND d.ad_id = ANY($1) AND d.creative_code IS NOT NULL AND lower(d.creative_code) = lower(v.code)', [ids]);
      const b = await db.query('UPDATE ad_perf d SET video_id = va.video_id FROM video_ad va WHERE d.video_id IS NULL AND d.ad_id = ANY($1) AND d.ad_id = va.ad_id', [ids]);
      total += (a.rowCount ?? 0) + (b.rowCount ?? 0) + (await linkByName(db, ids, known));
    }
  }

  async function store(rows, from, to, counters, refuse) {
    const seen = new Set();
    const clean = [];
    rows.forEach((r) => {
      counters.rows_in++;
      const c = cleanRow(r, from, to);
      if (c.reason) return refuse(c.reason);
      const k = `${c.adId}\u0000${c.day}`;
      if (seen.has(k)) return refuse('duplicate');
      seen.add(k);
      c.hash = hashOf(c);
      clean.push(c);
    });
    for (let i = 0; i < clean.length; i += WRITE_CHUNK) {
      const part = clean.slice(i, i + WRITE_CHUNK);
      const old = new Map((await pool.query('SELECT ad_id, day::text AS day, row_hash FROM ad_perf WHERE (ad_id, day) IN (SELECT * FROM unnest($1::text[], $2::date[]))', [part.map((c) => c.adId), part.map((c) => c.day)])).rows.map((r) => [`${r.ad_id}\u0000${r.day}`, r.row_hash]));
      const todo = [];
      const add = { stored: 0, updated: 0, unchanged: 0 };
      for (const c of part) {
        const prev = old.get(`${c.adId}\u0000${c.day}`);
        if (prev === c.hash) add.unchanged++;
        else {
          todo.push(c);
          if (prev === undefined) add.stored++;
          else add.updated++;
        }
      }
      if (todo.length) {
        // الربط بالفيديو بيتصفّر لو كود الإبداع تغيّر (بيرجع ينربط بآخر الحلقة)؛ غير هيك ثابت
        await pool.query(
          `INSERT INTO ad_perf (ad_id, day, adset_id, campaign_id, ad_name, creative_code, country, product_code, spend, meta_spend, impressions, video3s, results, pixel_cost, real_cost, orders, mature_orders, confirmed, delivered, collected, rate_missing, row_hash)
           SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(ad_id text, day date, adset_id text, campaign_id text, ad_name text, creative_code text, country text, product_code text, spend numeric, meta_spend numeric, impressions int, video3s int, results int, pixel_cost numeric, real_cost numeric, orders int, mature_orders int, confirmed int, delivered int, collected int, rate_missing text, row_hash text)
           ON CONFLICT (ad_id, day) DO UPDATE SET adset_id = EXCLUDED.adset_id, campaign_id = EXCLUDED.campaign_id, ad_name = EXCLUDED.ad_name, country = EXCLUDED.country, product_code = EXCLUDED.product_code,
             spend = EXCLUDED.spend, meta_spend = EXCLUDED.meta_spend, impressions = EXCLUDED.impressions, video3s = EXCLUDED.video3s, results = EXCLUDED.results, pixel_cost = EXCLUDED.pixel_cost, real_cost = EXCLUDED.real_cost,
             orders = EXCLUDED.orders, mature_orders = EXCLUDED.mature_orders, confirmed = EXCLUDED.confirmed, delivered = EXCLUDED.delivered, collected = EXCLUDED.collected, rate_missing = EXCLUDED.rate_missing,
             video_id = CASE WHEN ad_perf.creative_code IS DISTINCT FROM EXCLUDED.creative_code THEN NULL ELSE ad_perf.video_id END, creative_code = EXCLUDED.creative_code, row_hash = EXCLUDED.row_hash, pulled_at = now()`,
          [JSON.stringify(todo.map((c) => ({ ad_id: c.adId, day: c.day, adset_id: c.adsetId, campaign_id: c.campaignId, ad_name: c.name, creative_code: c.code, country: c.country, product_code: c.product, spend: c.spend, meta_spend: c.metaSpend, impressions: c.impressions, video3s: c.video3s, results: c.results, pixel_cost: c.pixel, real_cost: c.real, orders: c.orders, mature_orders: c.mature, confirmed: c.confirmed, delivered: c.delivered, collected: c.collected, rate_missing: c.rate, row_hash: c.hash })))],
        );
      }
      counters.stored += add.stored; // بعد نجاح الكتابة بس: السحبة الفاشلة ما بتدّعي شي ما انخزن
      counters.updated += add.updated;
      counters.unchanged += add.unchanged;
    }
  }

  /** اقتصاديات المنتجات وإعدادات الحكم من آخر نطاق ناجح: بتتبدّل كاملة (المنتج اللي اختفى بينشال). */
  async function saveMeta({ products, judge }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM ad_product');
      if (products.length) {
        await client.query(
          `INSERT INTO ad_product (product_code, home_market, break_even_usd, economics_margin_usd, target_order_cost_usd, economics_estimated)
           SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(product_code text, home_market text, break_even_usd numeric, economics_margin_usd numeric, target_order_cost_usd numeric, economics_estimated boolean)`,
          [JSON.stringify(products.map((x) => ({ product_code: x.code, home_market: x.home, break_even_usd: x.breakEven, economics_margin_usd: x.margin, target_order_cost_usd: x.target, economics_estimated: x.estimated })))],
        );
      }
      await client.query('INSERT INTO ad_judge (data) VALUES ($1) ON CONFLICT (only_row) DO UPDATE SET data = EXCLUDED.data, pulled_at = now()', [JSON.stringify(judge)]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  async function execute(runId, from, to) {
    const counters = { rows_in: 0, stored: 0, updated: 0, unchanged: 0, refused: 0 };
    const refusals = [];
    let errorCode = null;
    try {
      const creds = await door();
      let meta = null;
      let problems = [];
      for (const [a, b] of windows(from, to)) {
        const got = await pull(creds, a, b);
        meta = got.meta; // الأحدث بيفوز: آخر نطاق = أحدث اقتصاديات وإعدادات
        problems = got.problems;
        await store(got.rows, a, b, counters, (reason) => {
          counters.refused++;
          if (refusals.length < REFUSAL_CAP) refusals.push([counters.rows_in, reason]);
        });
      }
      if (!meta) {
        await recordEvent(pool, { actor: 'system', verb: 'sync.meta_refused', entity: 'ad_perf', entityId: runId, summary: (problems.slice(0, META_PROBLEMS_SHOWN).join(', ') || 'unknown').slice(0, META_PROBLEMS_CHARS) }).catch(() => {});
        throw err('mediabuyer_bad_answer'); // بعد ما انكتبت الصفوف
      }
      await saveMeta(meta);
    } catch (e) {
      errorCode = typeof e?.code === 'string' && /^[a-z_]+$/.test(e.code) ? e.code : 'internal';
    }
    let linked = 0;
    try {
      linked = await link(pool);
      if (refusals.length) {
        await pool.query('INSERT INTO sync_refusal (run_id, row_no, reason) SELECT $1, * FROM unnest($2::int[], $3::text[])', [runId, refusals.map((r) => r[0]), refusals.map((r) => r[1])]);
      }
    } catch {
      errorCode ??= 'internal';
    }
    // عند الفشل: rows_in = اللي انحسم فعلاً (مش كل اللي وصل)، فالأرقام صادقة؛ والحالة failed
    if (errorCode) counters.rows_in = counters.stored + counters.updated + counters.unchanged + counters.refused;
    await pool.query(
      `UPDATE sync_run SET state = $2, finished_at = now(), rows_in = $3, stored = $4, updated = $5, unchanged = $6, refused = $7, linked = $8, error = $9 WHERE id = $1 AND state = 'running'`,
      [runId, errorCode ? 'failed' : 'done', counters.rows_in, counters.stored, counters.updated, counters.unchanged, counters.refused, linked, errorCode],
    );
    await recordEvent(pool, { actor: 'system', verb: errorCode ? 'sync.fail' : 'sync.done', entity: 'ad_perf', entityId: runId, summary: `${counters.stored}+${counters.updated}+${counters.unchanged}+${counters.refused}${errorCode ? ` ${errorCode}` : ''}` }).catch(() => {});
    await pool.query('DELETE FROM sync_run WHERE id IN (SELECT id FROM sync_run ORDER BY started_at DESC OFFSET $1)', [KEEP_RUNS]);
  }

  return {
    async recover() {
      await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE state = 'running'");
    },
    async drain() {
      await Promise.allSettled([...inflight]);
    },

    /** بيبدأ سحبة بالخلفية (202). days: كم يوم لورا (الافتراضي من إعداد sync.lookbackDays). */
    async run(by, { days } = {}) {
      if (days !== undefined && !(Number.isInteger(days) && days >= 1)) return fail(400, 'bad_days');
      const back = days ?? (await settings.get('sync.lookbackDays'));
      if (back > settings.def('sync.lookbackDays').max || Math.ceil(back / DOOR_MAX_DAYS) > MAX_CHUNKS) return fail(400, 'bad_days');
      const to = ammanDay(now()); // since وuntil صريحين بيوم عمّان
      const from = dayOf(dayMs(to) - (back - 1) * DAY_MS);
      await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE state = 'running' AND started_at < now() - ($1 || ' milliseconds')::interval", [String(STALE_RUN_MS)]);
      let id;
      try {
        id = (await pool.query('INSERT INTO sync_run (started_by, from_day, to_day) VALUES ($1, $2, $3) RETURNING id', [by, from, to])).rows[0].id;
      } catch (e) {
        if (e?.code === '23505') return fail(409, 'already_running');
        throw e;
      }
      await recordEvent(pool, { actor: by, verb: 'sync.start', entity: 'ad_perf', entityId: id, summary: `${from} → ${to}` }).catch(() => {}); // الحدث ما لازم يعلّق السحبة
      const job = execute(id, from, to).catch(async () => {
        await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'internal' WHERE id = $1 AND state = 'running'", [id]).catch(() => {});
      });
      inflight.add(job);
      void job.finally(() => inflight.delete(job));
      return { status: 202, body: { id, from, to } };
    },

    async runs(limit) {
      const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, LIST_MAX) : KEEP_RUNS;
      return (await pool.query(`SELECT id, state, started_at AS "startedAt", finished_at AS "finishedAt", from_day::text AS "from", to_day::text AS "to", rows_in AS "in", stored, updated, unchanged, refused, linked, error FROM sync_run ORDER BY started_at DESC LIMIT $1`, [n])).rows;
    },
    async refusals(runId) {
      return (await pool.query('SELECT row_no AS "row", reason FROM sync_refusal WHERE run_id = $1 ORDER BY row_no LIMIT $2', [runId, LIST_MAX])).rows;
    },
    /** إعلانات بلا فيديو: الاسم (أو المعرّف لو ما إلو اسم)، كود الإبداع، أيام، صرف، طلبات (الأكبر صرفاً أولاً). */
    async unlinked(limit) {
      const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, LIST_MAX) : LIST_MAX;
      return (await pool.query(`SELECT ad_id AS "adId", coalesce(max(ad_name), ad_id) AS "adName", max(creative_code) AS "creativeCode", count(*)::int AS days, sum(spend)::float8 AS spend, sum(orders)::float8 AS orders, count(*) FILTER (WHERE spend IS NULL)::int AS "noSpendDays" FROM ad_perf WHERE video_id IS NULL GROUP BY ad_id ORDER BY coalesce(sum(spend), 0) DESC, ad_id LIMIT $1`, [n])).rows;
    },
    /** مجموع نتائج فيديو (بكوده)، أو null لو ما بنعرف الفيديو. الجمع للعدّ بس؛ التكلفة ما بتتجمّع من أيام (بالعقد: نسبة جمعين). */
    async videoTotals(code) {
      const v = (await pool.query('SELECT id, code FROM video WHERE lower(code) = lower($1)', [String(code)])).rows[0];
      if (!v) return null;
      const t = (await pool.query(`SELECT count(*)::int AS days, min(day)::text AS "firstDay", max(day)::text AS "lastDay", sum(spend)::float8 AS spend, sum(results)::float8 AS results, count(*) FILTER (WHERE spend IS NULL)::int AS "noSpendDays", coalesce(sum(orders), 0)::float8 AS orders, coalesce(sum(confirmed), 0)::float8 AS confirmed, coalesce(sum(delivered), 0)::float8 AS delivered, coalesce(sum(collected), 0)::float8 AS collected FROM ad_perf WHERE video_id = $1`, [v.id])).rows[0];
      return { code: v.code, ...t };
    },
    /** تشخيص الربط: كم صف إلو كود إبداع، كم كود مختلف، كم كود إلو فيديو بالبنك، وعيّنات صغيرة من الجهتين (أكواد بس، بلا بيانات زبائن). */
    async codeStats() {
      const t = (await pool.query(`SELECT (SELECT count(*) FROM ad_perf)::int AS rows, (SELECT count(DISTINCT ad_id) FROM ad_perf)::int AS ads,
          (SELECT count(*) FROM ad_perf WHERE creative_code IS NOT NULL)::int AS "rowsWithCode",
          (SELECT count(DISTINCT lower(creative_code)) FROM ad_perf WHERE creative_code IS NOT NULL)::int AS "distinctCodes",
          (SELECT count(DISTINCT lower(p.creative_code)) FROM ad_perf p JOIN video v ON lower(v.code) = lower(p.creative_code))::int AS "codesInBank",
          (SELECT count(*) FROM ad_perf WHERE video_id IS NOT NULL)::int AS "linkedRows",
          (SELECT count(*) FROM video)::int AS "bankVideos"`)).rows[0];
      const noMatch = (await pool.query(`SELECT min(creative_code) AS code, count(*)::int AS days FROM ad_perf p WHERE creative_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM video v WHERE lower(v.code) = lower(p.creative_code)) GROUP BY lower(creative_code) ORDER BY count(*) DESC, min(creative_code) LIMIT $1`, [CODE_SAMPLE])).rows;
      const bank = (await pool.query('SELECT code FROM video ORDER BY created_at DESC, code LIMIT $1', [CODE_SAMPLE])).rows.map((r) => r.code);
      // إعلانات بلا كود إبداع: كم اسمها بيتقرا (المنتج_Vnnn) وكم منتجه معروف، وعيّنات
      const names = (await pool.query('SELECT ad_id, max(ad_name) AS name FROM ad_perf d WHERE creative_code IS NULL AND video_id IS NULL AND ad_name IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ad_perf x WHERE x.ad_id = d.ad_id AND (x.creative_code IS NOT NULL OR x.video_id IS NOT NULL)) GROUP BY ad_id ORDER BY ad_id LIMIT $1', [NAME_SCAN_MAX])).rows;
      const known = new Set((await pool.query('SELECT lower(product_code) AS c FROM ad_product UNION SELECT lower(code) FROM product')).rows.map((r) => r.c));
      const keys = [];
      const unparsed = [];
      let unknownProduct = 0;
      let readable = 0;
      for (const n of names) {
        const p = parseAdName(n.name);
        if (!p) {
          if (unparsed.length < CODE_SAMPLE) unparsed.push(n.name);
        }
        else if (!known.has(p.product.toLowerCase())) unknownProduct += 1;
        else {
          readable += 1;
          if (keys.length < CODE_SAMPLE && !keys.includes(`${p.product}_${p.v}`)) keys.push(`${p.product}_${p.v}`);
        }
      }
      return { ...t, sampleNoMatch: noMatch, sampleBank: bank, nameAds: names.length, nameKeyAds: readable, nameUnknownProduct: unknownProduct, sampleNameKeys: keys, sampleUnparsed: unparsed };
    },
    /** rows: كل الأيام المخزّنة، unlinked: أيام بلا فيديو (فهرس جزئي). */
    async counts() {
      return (await pool.query('SELECT (SELECT count(*) FROM ad_perf)::int AS rows, (SELECT count(*) FROM ad_perf WHERE video_id IS NULL)::int AS unlinked')).rows[0];
    },
  };
}
