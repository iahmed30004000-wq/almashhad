// قارئ «hub-read.v1» من الميديا باير: بنك الفيديو (GET /api/v1/hub/videos) ونتائج التيست (GET /api/v1/hub/test-results). قراءة بس.
// العقد: docs/MASHHAD_READ_HUB.md (الأصل: HUB_READ_CONTRACT_AR.md بمستودع الميديا باير). العنوان والمفتاح من الخزنة، فاضيين لحد ما أحمد يحطهم.
// الباب عندهم (H4) لسا ما نزل: القارئ بيضل ساكت وبيقول «ما انربط لسا» (ما في مفتاح) أو «الباب ما نزل» (404)، ولا بيعتبرها عطل.
// الحكم (verdict) للعرض بس: بنمرّره زي ما إجا ولا بنحسبه ولا بنبني عليه قرار. الناقص null مش صفر.
import { httpsGet } from './adsync.mjs';

export const SCHEMA = 'hub-read.v1';
const PATHS = { videos: '/api/v1/hub/videos', results: '/api/v1/hub/test-results' };
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/; // تقني: نمط العقد (حرف أو رقم أول، حروف إنجليزية وأرقام و_ . -، لحد 60)
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;
const CURSOR = /^[A-Za-z0-9_.=-]{1,300}$/; // تقني: المؤشر مبهم، بنمرّره بس لو شكله آمن
const VIDEO_STATUS = ['bank', 'requested', 'ready', 'uploaded', 'testing', 'winner', 'fatigued', 'dropped'];
const VERDICTS = ['new', 'running', 'wronged', 'wronged_twice', 'succeeded', 'failed'];
const COUNTRIES = ['SY', 'JO'];
const BASIS = /^owner_rule_v\d{1,4}$/;
const MAX_LIMIT = 200; // تقني: حد الصفحة بالعقد
const CACHE_MAX = 50; // تقني: أقصى ردود مخزّنة بالذاكرة
const MS_PER_SECOND = 1000; // تقني: مللي ثانية بالثانية (وحدة تحويل)
const MAX_COUNT = 1e9; // تقني: سقف منطقي لعدد طلبات الفيديو

const bad = (message = 'bad_request') => Object.assign(new Error(message), { status: 400 });
const upstream = (code) => Object.assign(new Error(code), { status: 502 });
const orNull = (v, ok) => (v === null || v === undefined ? null : ok(v) ? v : undefined); // undefined = تالف

/** مدخلات الباب: كل قيمة بتتفحص قبل ما تروح بالرابط. بيرجّع URLSearchParams أو بيرمي 400. */
function queryOf(kind, q) {
  const out = new URLSearchParams();
  const allowed = kind === 'videos' ? ['status', 'product', 'since', 'limit', 'cursor'] : ['product', 'country', 'since', 'limit', 'cursor'];
  for (const k of Object.keys(q)) if (!allowed.includes(k)) throw bad();
  if (q.status !== undefined) {
    const list = String(q.status).split(',');
    if (!list.length || !list.every((s) => VIDEO_STATUS.includes(s))) throw bad();
    out.set('status', [...new Set(list)].join(','));
  }
  if (q.product !== undefined) {
    if (!PLAIN.test(String(q.product))) throw bad();
    out.set('product', q.product);
  }
  if (q.country !== undefined) {
    if (!COUNTRIES.includes(String(q.country))) throw bad();
    out.set('country', q.country);
  }
  if (q.since !== undefined) {
    if (!DAY.test(String(q.since)) || Number.isNaN(Date.parse(`${q.since}T00:00:00Z`))) throw bad();
    out.set('since', q.since);
  }
  if (q.limit !== undefined) {
    const n = Number(q.limit);
    if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw bad();
    out.set('limit', String(n));
  }
  if (q.cursor !== undefined) {
    if (!CURSOR.test(String(q.cursor))) throw bad();
    out.set('cursor', q.cursor);
  }
  return out;
}

// كل صف بيتفحص ويتنقّى بقايمة حقول صريحة (الحقل الغريب بيتجاهل: العقد بيسمح بإضافة حقول)؛ الصف التالف بيتشال وبيتعدّ.
function cleanVideo(r) {
  if (!r || typeof r !== 'object') return null;
  const createdAt = orNull(r.createdAt, (v) => typeof v === 'string' && ISO.test(v));
  const updatedAt = orNull(r.updatedAt, (v) => typeof v === 'string' && ISO.test(v));
  if (![r.job, r.number, r.productCode].every((v) => typeof v === 'string' && PLAIN.test(v)) || !VIDEO_STATUS.includes(r.status) || createdAt === undefined || updatedAt === undefined) return null;
  return { job: r.job, number: r.number, productCode: r.productCode, status: r.status, createdAt, updatedAt };
}

function cleanResult(r) {
  if (!r || typeof r !== 'object') return null;
  const verdict = orNull(r.verdict, (v) => VERDICTS.includes(v));
  const decidedOn = orNull(r.decidedOn, (v) => typeof v === 'string' && DAY.test(v));
  const basis = orNull(r.basis, (v) => typeof v === 'string' && BASIS.test(v));
  const confirmedOrders = orNull(r.confirmedOrders, (v) => Number.isInteger(v) && v >= 0 && v <= MAX_COUNT);
  if (![r.number, r.productCode].every((v) => typeof v === 'string' && PLAIN.test(v)) || !COUNTRIES.includes(r.country) || [verdict, decidedOn, basis, confirmedOrders].includes(undefined)) return null;
  return { number: r.number, productCode: r.productCode, country: r.country, verdict, decidedOn, basis, confirmedOrders };
}

export function createHubRead({ vault, settings, get = httpsGet, now = () => Date.now() }) {
  const cache = new Map(); // مفتاح الباب+المدخلات ← { at, body }

  async function target() {
    const base = await vault.get('hub.baseUrl');
    const token = await vault.get('hub.token');
    return base && token ? { base, token } : null;
  }

  async function call(kind, q) {
    const params = queryOf(kind, q);
    const t = await target();
    if (!t) return { linked: false }; // ما انربط لسا: ساكت، مش خطأ
    const key = `${kind}?${params.toString()}`;
    const ttl = (await settings.get('hub.cacheSeconds')) * MS_PER_SECOND;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttl) return hit.body;
    const url = new URL(`${PATHS[kind]}${params.size ? `?${params}` : ''}`, t.base);
    if (url.protocol !== 'https:' || `${url.origin}/` !== t.base) throw upstream('hub_bad_url'); // الأصل لازم يبقى نفس المخزّن، https بس
    let res;
    try {
      res = await get(url, { authorization: `Bearer ${t.token}`, accept: 'application/json' }); // المفتاح بالترويسة بس، أبداً بالرابط
    } catch (e) {
      throw upstream(e?.code === 'mediabuyer_private_address' ? 'hub_private_address' : e?.code === 'mediabuyer_too_big' ? 'hub_too_big' : 'hub_unreachable');
    }
    if (res.status === 404) return { linked: true, available: false, reason: 'not_ready' }; // الباب (H4) لسا ما نزل عندهم
    if (res.status === 401 || res.status === 403) throw upstream('hub_denied');
    if (res.status === 429) throw upstream('hub_throttled');
    if (res.status !== 200) throw upstream('hub_error'); // أي 3xx بيجي هون: ما بنتبع تحويل
    let j;
    try {
      j = JSON.parse(res.text);
    } catch {
      throw upstream('hub_bad_answer');
    }
    if (!j || j.schema !== SCHEMA || !Array.isArray(j.items)) throw upstream('hub_bad_answer'); // نسخة غير معروفة = ما بنفهمها
    const clean = kind === 'videos' ? cleanVideo : cleanResult;
    const items = j.items.map(clean).filter(Boolean);
    const cursor = typeof j.nextCursor === 'string' && CURSOR.test(j.nextCursor) ? j.nextCursor : null;
    const theirs = Number.isInteger(j.skipped) && j.skipped >= 0 ? j.skipped : 0;
    const body = {
      linked: true,
      available: true,
      schema: SCHEMA,
      generatedAt: typeof j.generatedAt === 'string' && ISO.test(j.generatedAt) ? j.generatedAt : null,
      items,
      nextCursor: cursor,
      skipped: theirs + (j.items.length - items.length), // اللي رفضوه + اللي رفضناه
      ...(kind === 'results' ? { displayOnly: true } : {}), // الحكم للعرض بس: ممنوع نبني عليه قرار
    };
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now(), body });
    return body;
  }

  return {
    SCHEMA,
    /** ما انربط لسا / مربوط (العنوان والمفتاح موجودين). ما بيعمل نداء. */
    async status() {
      return { linked: Boolean(await target()) };
    },
    videos: (q = {}) => call('videos', q),
    testResults: (q = {}) => call('results', q),
  };
}
