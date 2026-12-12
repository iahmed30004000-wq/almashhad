// مزيج البنك و«الناقص»: كم قطعة من كل نوع ناقصة لكل منتج لنوصل لهدف الفيديوهات، حقيقي مقابل ذكاء اصطناعي، وكم رصيد فلو بدها.
// كل الأرقام إعدادات (bank.* بـ settings.mjs) أو بيانات (piecetypes.json: perVideo وcap/capSetting)؛ ما بنكتب رقم تجاري هون.
import { recordEvent } from './events.mjs';

const BAD_INPUT = 422; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const PCT = 100; // وحدة: النسبة المئوية
const MAX_PRODUCTS = 500; // تقني: أقصى منتجات بالجدول
const MAX_JOBS_PER_CALL = 20; // تقني: أقصى شغلات لقطات بنداء وحد (حماية من فيضان)
const LOCK_KEY = 7370001; // تقني: رقم قفل المستشار لطلب شغلات فلو (بيمنع ضغطتين بنفس اللحظة)
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const OPEN = ['queued', 'running', 'needs_hand'];

const err = (status, error) => Object.assign(new Error(error), { status });

export function createBank({ pool, settings, jobs, types }) {
  const TYPES = types.types;
  const counted = Object.entries(TYPES).filter(([, t]) => !t.raw && Number.isInteger(t.perVideo) && t.perVideo > 0);

  async function config() {
    const [target, aiShare, credits, batch] = await Promise.all([settings.get('bank.targetVideos'), settings.get('bank.aiSharePct'), settings.get('bank.flowCreditsPerClip'), settings.get('bank.flowBatch')]);
    const caps = {};
    for (const [k, t] of counted) caps[k] = t.capSetting ? await settings.get(t.capSetting) : t.cap;
    return { target, aiShare, credits, batch, caps };
  }

  /** الناقص لكل منتج. only = رمز منتج واحد (أو undefined = كل المنتجات). */
  async function gap(only, client = pool) {
    if (only !== undefined && only !== null && only !== '' && (typeof only !== 'string' || !CODE_RE.test(only))) throw err(BAD_INPUT, 'bad_product');
    const cfg = await config();
    const prods = (await client.query('SELECT id, code, name FROM product WHERE ($1::text IS NULL OR lower(code) = lower($1)) ORDER BY code LIMIT $2', [only || null, MAX_PRODUCTS])).rows;
    const have = new Map();
    for (const r of (await client.query("SELECT product_id, type, source, count(*)::int AS n FROM piece WHERE state = 'ready' AND product_id IS NOT NULL GROUP BY product_id, type, source")).rows) have.set(`${r.product_id}|${r.type}|${r.source}`, r.n);
    // لقطات فلو لسا بالطريق (شغلات مفتوحة): بتنحسب عشان ما نطلب مرتين
    const pending = new Map();
    for (const r of (await client.query("SELECT payload->>'product' AS product, payload->>'piece_type' AS piece_type, COALESCE(sum((payload->>'count')::int), 0)::int AS n FROM job WHERE type = 'clips' AND status = ANY($1) AND payload ? 'piece_type' AND (payload->>'count') ~ '^[0-9]{1,6}$' GROUP BY 1, 2", [OPEN])).rows) pending.set(`${String(r.product).toLowerCase()}|${r.piece_type}`, r.n);
    const out = [];
    for (const p of prods) {
      const rows = [];
      const sum = { haveReal: 0, haveAi: 0, missingReal: 0, missingAi: 0, pendingAi: 0, toQueueAi: 0 };
      for (const [k, t] of counted) {
        const cap = cfg.caps[k];
        const need = Math.ceil((cfg.target * t.perVideo) / cap);
        const needAi = Math.round((need * cfg.aiShare) / PCT);
        const needReal = need - needAi;
        const haveReal = have.get(`${p.id}|${k}|real`) ?? 0;
        const haveAi = have.get(`${p.id}|${k}|ai`) ?? 0;
        const missingReal = Math.max(0, needReal - haveReal);
        const missingAi = Math.max(0, needAi - haveAi);
        const pendingAi = pending.get(`${p.code.toLowerCase()}|${k}`) ?? 0;
        const toQueueAi = Math.max(0, missingAi - pendingAi);
        rows.push({ type: k, label: t.label, perVideo: t.perVideo, cap, need, needReal, needAi, haveReal, haveAi, missingReal, missingAi, pendingAi, toQueueAi, credits: missingAi * cfg.credits });
        sum.haveReal += haveReal;
        sum.haveAi += haveAi;
        sum.missingReal += missingReal;
        sum.missingAi += missingAi;
        sum.pendingAi += pendingAi;
        sum.toQueueAi += toQueueAi;
      }
      const have_ = sum.haveReal + sum.haveAi; // الحصة الحالية من الموجود فعلاً (اللي بالطريق ما بيحسب: بيمنع تكرار الطلب بس)
      // حصة الذكاء الاصطناعي: تحت المطلوب (أو البنك فاضي) ← اطلب لقطات فلو؛ فوق ← وقّف فلو واطلب روابط من ميوز
      let action = 'ok';
      if (have_ > 0 && sum.haveAi * PCT > cfg.aiShare * have_) action = 'pause_flow';
      else if (sum.toQueueAi > 0) action = 'queue_flow';
      out.push({ product: p.code, name: p.name, types: rows, totals: { ...sum, credits: sum.toQueueAi * cfg.credits, aiSharePctNow: have_ ? Math.round((sum.haveAi * PCT) / have_) : null }, action });
    }
    return { settings: { targetVideos: cfg.target, aiSharePct: cfg.aiShare, flowCreditsPerClip: cfg.credits, flowBatch: cfg.batch }, products: out };
  }

  return {
    gap: (only) => gap(only),

    /** بيحط شغلات «لقطات» لهيرمز على قد الناقص بالذكاء الاصطناعي (ناقص بعد طرح اللي بالطريق)، دفعات بحجم bank.flowBatch.
     * بس للمنتجات اللي حصتها تحت المطلوب. بيحتاج جلسة أحمد (رصيد فلو). */
    async queueFlow({ product } = {}, actor) {
      const client = await pool.connect();
      try {
        await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
        const g = await gap(product, client);
        const batch = g.settings.flowBatch;
        let queued = 0;
        let clips = 0;
        outer: for (const p of g.products) {
          if (p.action !== 'queue_flow') continue;
          for (const t of p.types) {
            let left = t.toQueueAi;
            while (left > 0) {
              if (queued >= MAX_JOBS_PER_CALL) break outer;
              const count = Math.min(batch, left);
              try {
                await jobs.put({ type: 'clips', ref: `bank-${p.product}-${t.type}`.slice(0, 100), payload: { product: p.product, piece_type: t.type, count } }, actor); // تقني: طول المرجع الأقصى
              } catch (e) {
                if (e.status === CONFLICT) break outer; // اللوحة ممتلئة
                throw e;
              }
              queued += 1;
              clips += count;
              left -= count;
            }
          }
        }
        if (queued) await recordEvent(pool, { actor, verb: 'bank.queue_flow', entity: 'bank', entityId: null, summary: `${queued} jobs, ${clips} clips${product ? ` ${product}` : ''}` });
        return { queued, clips, credits: clips * g.settings.flowCreditsPerClip };
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
        client.release();
      }
    },
  };
}
