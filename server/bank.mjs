// مزيج البنك و«الناقص»: كم قطعة من كل نوع ناقصة لكل منتج لنوصل لهدف الفيديوهات، حقيقي مقابل ذكاء اصطناعي، وكم رصيد فلو بدها.
// كل الأرقام إعدادات (bank.* بـ settings.mjs) أو بيانات (piecetypes.json: perVideo وcap/capSetting)؛ ما بنكتب رقم تجاري هون.
import { recordEvent } from './events.mjs';
import { DEFS } from './settings.mjs';
import { createAssembler } from './assembler.mjs';
import { createGates } from './gates.mjs';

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
  for (const [name, t] of Object.entries(TYPES)) {
    if (t.raw) continue;
    if (!Number.isInteger(t.perVideo) || t.perVideo < 0) throw new Error(`piecetypes.json: perVideo لازم رقم صحيح للنوع ${name}`);
    const capNum = Number.isInteger(t.cap) && t.cap > 0;
    if (t.perVideo > 0 && (capNum === Boolean(t.capSetting) || (t.capSetting && !DEFS.some((d) => d.key === t.capSetting)))) throw new Error(`piecetypes.json: سقف النوع ${name} لازم cap رقم أو capSetting إعداد معروف`);
  }
  const counted = Object.entries(TYPES).filter(([, t]) => !t.raw && Number.isInteger(t.perVideo) && t.perVideo > 0);

  async function config() {
    const [target, aiShare, credits, batch, series] = await Promise.all([settings.get('bank.targetVideos'), settings.get('bank.aiSharePct'), settings.get('bank.flowCreditsPerClip'), settings.get('bank.flowBatch'), settings.get('bank.seriesSize')]);
    const caps = {};
    for (const [k, t] of counted) caps[k] = t.capSetting ? await settings.get(t.capSetting) : t.cap;
    return { target, aiShare, credits, batch, series, caps };
  }
  // إعدادات المجمّع: هدف المنتج، حجم السلسلة، وزن التنويع، الدرجة المحايدة، سقوف الأنواع
  const configAssembler = async () => {
    const [target, series, weight, neutral, maxWithout] = await Promise.all([settings.get('bank.targetVideos'), settings.get('bank.seriesSize'), settings.get('bank.diversityWeight'), settings.get('bank.neutralScore'), settings.get('golden.maxBatchesWithout')]);
    const caps = {};
    for (const [k, t] of counted) caps[k] = t.capSetting ? await settings.get(t.capSetting) : t.cap;
    return [target, series, weight, neutral, caps, maxWithout];
  };

  /** الناقص لكل منتج. only = رمز منتج واحد (أو undefined = كل المنتجات). */
  async function gap(only, client = pool, opts = {}) {
    if (only !== undefined && only !== null && only !== '' && (typeof only !== 'string' || !CODE_RE.test(only))) throw err(BAD_INPUT, 'bad_product');
    const cfg = await config();
    const found = (await client.query('SELECT id, code, name FROM product WHERE ($1::text IS NULL OR lower(code) = lower($1)) ORDER BY code LIMIT $2', [only || null, MAX_PRODUCTS + 1])).rows;
    const truncated = found.length > MAX_PRODUCTS;
    const prods = found.slice(0, MAX_PRODUCTS);
    const ids = prods.map((p) => p.id);
    const have = new Map();
    for (const r of (await client.query("SELECT product_id, type, CASE WHEN source = 'own' THEN 'real' ELSE source END AS source, count(*)::int AS n FROM piece WHERE state = 'ready' AND clean IS DISTINCT FROM false AND product_id = ANY($1) GROUP BY product_id, type, 3", [ids])).rows) have.set(`${r.product_id}|${r.type}|${r.source}`, r.n);
    // لقطات فلو لسا بالطريق (شغلات مفتوحة): بتنحسب عشان ما نطلب مرتين
    const pending = new Map();
    // الباقي من كل شغلة = العدد المطلوب ناقص اللي سجّلته فعلاً (بيمنع عدّها مرتين: مرة بالطريق ومرة موجودة)
    for (const r of (await client.query("SELECT payload->>'product' AS product, payload->>'piece_type' AS piece_type, sum(GREATEST(0, (payload->>'count')::int - (SELECT count(*) FROM piece p WHERE p.job_id = j.id AND p.state = 'ready' AND p.type = j.payload->>'piece_type')))::bigint AS n FROM job j WHERE j.type = 'flow_clip' AND j.status = ANY($1) AND j.payload ? 'piece_type' AND (j.payload->>'count') ~ '^[0-9]{1,6}$' GROUP BY 1, 2", [OPEN])).rows) pending.set(`${String(r.product).toLowerCase()}|${r.piece_type}`, Number(r.n));
    const combos = new Map();
    for (const r of (await client.query("SELECT product_id, state, count(*)::int AS n FROM combo WHERE product_id = ANY($1) AND state <> 'canceled' GROUP BY product_id, state", [ids])).rows) combos.set(`${r.product_id}|${r.state}`, r.n);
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
        rows.push({ type: k, label: t.label, perVideo: t.perVideo, cap, need, needReal, needAi, haveReal, haveAi, missingReal, missingAi, pendingAi, toQueueAi, credits: toQueueAi * cfg.credits });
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
      out.push({ product: p.code, combos: { planned: combos.get(`${p.id}|planned`) ?? 0, queued: combos.get(`${p.id}|queued`) ?? 0, review: combos.get(`${p.id}|review`) ?? 0, done: combos.get(`${p.id}|done`) ?? 0, golden: combos.get(`${p.id}|golden`) ?? 0, closed: combos.get(`${p.id}|closed`) ?? 0 }, ...(opts.names === false ? {} : { name: p.name }), types: rows, totals: { ...sum, credits: sum.toQueueAi * cfg.credits, aiSharePctNow: have_ ? Math.round((sum.haveAi * PCT) / have_) : null }, action });
    }
    return { ...(opts.settings === false ? {} : { settings: { targetVideos: cfg.target, aiSharePct: cfg.aiShare, flowCreditsPerClip: cfg.credits, flowBatch: cfg.batch, seriesSize: cfg.series } }), truncated, products: out };
  }

  const assembler = createAssembler({ pool, jobs, types, config: { assembler: configAssembler } });
  const gates = createGates({ pool, settings, jobs });
  jobs.setGate(gates.hook);

  return {
    ...assembler,
    checkScenario: gates.checkScenario,
    checkMontage: gates.checkMontage,
    checkClip: gates.checkClip,
    gap: (only, opts) => gap(only, pool, opts),

    /** بيحط شغلات «لقطات فلو» (شغل Claude) على قد الناقص بالذكاء الاصطناعي (ناقص بعد طرح اللي بالطريق والموجود)، دفعات بحجم bank.flowBatch.
     * بس للمنتجات اللي حصتها مش فوق المطلوب. بيحتاج جلسة أحمد (رصيد فلو) ومنتج محدّد، وعدد اللقطات اللي شافها (expectClips): لو الحساب كبر منها ما بينفّذ (changed).
     * قفل بلا انتظار: ضغطتين بنفس اللحظة ← التانية busy. بيرجّع partial لو وقف بنص الطريق (board_full | call_limit). */
    async queueFlow({ product, expectClips } = {}, actor) {
      if (typeof product !== 'string' || !CODE_RE.test(product)) throw err(BAD_INPUT, 'bad_product');
      if (!Number.isInteger(expectClips) || expectClips < 0) throw err(BAD_INPUT, 'expect_required');
      const client = await pool.connect();
      let queued = 0;
      let clips = 0;
      let partial;
      let credits;
      try {
        await client.query('BEGIN');
        if (!(await client.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [LOCK_KEY])).rows[0].ok) throw err(CONFLICT, 'busy');
        const g = await gap(product, client);
        const batch = g.settings.flowBatch;
        credits = g.settings.flowCreditsPerClip;
        const total = g.products.filter((p) => p.action === 'queue_flow').reduce((a, p) => a + p.totals.toQueueAi, 0);
        if (total > expectClips) throw err(CONFLICT, 'changed');
        outer: for (const p of g.products) {
          if (p.action !== 'queue_flow') continue;
          for (const t of p.types) {
            let left = t.toQueueAi;
            while (left > 0) {
              if (queued >= MAX_JOBS_PER_CALL) {
                partial = 'call_limit';
                break outer;
              }
              const count = Math.min(batch, left);
              try {
                await jobs.put({ type: 'flow_clip', ref: `bank-${p.product}-${t.type}`.slice(0, 100), payload: { product: p.product, piece_type: t.type, count } }, actor); // تقني: طول المرجع الأقصى
              } catch (e) {
                if (e.status === CONFLICT) {
                  partial = 'board_full'; // اللوحة ممتلئة
                  break outer;
                }
                throw e;
              }
              queued += 1;
              clips += count;
              left -= count;
            }
          }
        }
        return { queued, clips, credits: clips * credits, ...(partial ? { partial } : {}) };
      } finally {
        await client.query('ROLLBACK').catch(() => {}); // ما في كتابة بهالاتصال: بس القفل
        client.release();
        if (queued) await recordEvent(pool, { actor, verb: 'bank.queue_flow', entity: 'bank', entityId: '', summary: `${queued} jobs, ${clips} clips ${product}${partial ? ` ${partial}` : ''}` }).catch(() => {}); // حتى لو وقف بنص الطريق، الأثر بيتسجّل
      }
    },
  };
}
