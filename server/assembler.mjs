// المجمّع: بيرتّب تركيبات الفيديو (هوك + مشاهد شرح + لقطات منتج + دخيلة + نهاية + CTA) الأفضل والأكثر اختلافاً أول، بسلاسل، لحد هدف المنتج.
// الدالة plan نقية (بلا قاعدة) عشان تنختبر؛ createAssembler بيربطها بالجداول وبالإعدادات. كل الأرقام إعدادات (bank.*) أو بيانات (piecetypes.json).
import { createHash } from 'node:crypto';
import { recordEvent } from './events.mjs';

const BAD_INPUT = 422; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const NOT_FOUND = 404; // تقني: رمز HTTP
const MAX_ATTEMPTS = 60; // تقني: محاولات إيجاد تركيبة مختلفة قبل ما نوقف
const MAX_JOBS_PER_CALL = 100; // تقني: أقصى شغلات مونتاج بنداء وحد (= أعلى قيمة لـbank.seriesSize)
const MAX_PLAN_PER_CALL = 500; // تقني: أقصى تركيبات بخطة وحدة (الباقي بنداء تاني) عشان ما نكتم الخادم
const MAX_LIST = 200; // تقني: أقصى تركيبات بالقائمة
const LOCK_KEY = 7370002; // تقني: رقم قفل المجمّع: خطة أو طلب مونتاج واحد بنفس الوقت لكل المنتجات (أحمد لحاله فما بنحتاج قفل لكل منتج)
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCORE_MAX = 100; // وحدة: أعلى درجة

const err = (status, error) => Object.assign(new Error(error), { status });

export const recipeKey = (ids) => createHash('sha256').update([...ids].sort().join(',')).digest('hex');

/** عدد توليفات k من n بلا ترتيب (BigInt عشان ما يفيض). */
const choose = (n, k) => {
  if (k < 0 || n < k) return 0n; // تقني: عدّ توليفات (صفر وواحد BigInt)
  let r = 1n; // تقني: عدّ توليفات (صفر وواحد BigInt)
  for (let i = 1; i <= k; i += 1) r = (r * BigInt(n - k + i)) / BigInt(i);
  return r;
};

/**
 * التلات أعداد (ح6) من القطع الجاهزة للمنتج. all = كل القطع الجاهزة (حتى غير النظيفة) بكل التوليفات بين الأنواع؛
 * meaningful = بالقطع النظيفة بس (اللي بتصلح للتجميع)؛ noRepeat = سقف الفيديوهات بلا ما قطعة تعدّي سقف استخدامها (أقل من meaningful وأقل من قدرة كل نوع).
 * limiting = الأنواع اللي قدرتها هي الأقل (هي اللي بتوقف العدد). الأعداد نصوص (BigInt).
 * poolsAll/pools: { type: عدد القطع } · shape: [{ type, n }] · caps: { type: سقف استخدام القطعة }
 */
export function counts({ poolsAll, pools, shape, caps }) {
  if (!shape.length) return { all: '0', meaningful: '0', noRepeat: '0', limiting: [], capacity: [] };
  let all = 1n; // تقني: عدّ توليفات (صفر وواحد BigInt)
  let meaningful = 1n; // تقني: عدّ توليفات (صفر وواحد BigInt)
  for (const { type, n } of shape) {
    all *= choose(poolsAll[type] ?? 0, n);
    meaningful *= choose(pools[type] ?? 0, n);
  }
  const capacity = shape.map(({ type, n }) => ({ type, capacity: Math.floor(((pools[type] ?? 0) * (caps[type] ?? 0)) / n) }));
  const low = capacity.reduce((a, c) => Math.min(a, c.capacity), Number.MAX_SAFE_INTEGER);
  const noRepeat = meaningful < BigInt(low) ? meaningful : BigInt(low);
  return { all: String(all), meaningful: String(meaningful), noRepeat: String(noRepeat), limiting: capacity.filter((c) => c.capacity === low).map((c) => c.type), capacity };
}

/**
 * pools: { type: [{ id, score|null }] }  ·  shape: [{ type, n }] بترتيب ظهورها بالفيديو  ·  caps: { type: أقصى استخدام للقطعة }
 * usage: Map(pieceId → كم تركيبة فعّالة بتستعملها)  ·  existingKeys: Set(recipe_key)  ·  count: كم تركيبة بدنا
 * الاختيار: لكل مكان بالتركيبة أعلى (درجة − وزن التنويع × مرات الاستخدام)؛ القطعة اللي وصلت سقفها ما بتنختار (الهوك سقفه 1).
 * تركيبة مكرّرة ← بنزحزح الاختيار بمكان ثاني. بيرجّع [{ pieceIds, score }] بالترتيب (الأفضل أول).
 */
export const videoCodeOf = (rank, video) => `${video.prefix}${String(rank).padStart(video.digits, '0')}`;

/** نص الملف الصغير جنب الفيديو: سطر للفيديو وسطر لكل قطعة؛ الاسم بيتنضّف من الأسطر عشان ما حدا يزوّر سطر. */
export const sidecarText = (v, video) => [`${v.code} · ${v.product} · ${video.seriesLabel} ${v.batch}`, ...v.pieces.map((p) => `${p.pos}. ${p.code} ${p.label} (${p.sourceLabel ?? p.source})${p.name ? ` — ${String(p.name).replace(/\s+/g, ' ')}` : ''}`)].join('\n');

export function plan({ pools, shape, caps, usage, existingKeys, count, neutral, weight }) {
  const used = new Map(usage);
  const keys = new Set(existingKeys);
  const out = [];
  while (out.length < count) {
    const offsets = shape.map(() => 0);
    let found = null;
    for (let attempt = 0; attempt <= MAX_ATTEMPTS && !found; attempt += 1) {
      const chosen = new Set();
      const picks = [];
      let ok = true;
      for (let i = 0; i < shape.length && ok; i += 1) {
        const { type, n } = shape[i];
        const cand = (pools[type] ?? [])
          .filter((p) => (used.get(p.id) ?? 0) < caps[type] && !chosen.has(p.id))
          .map((p) => ({ id: p.id, score: p.score ?? neutral, adj: (p.score ?? neutral) - weight * (used.get(p.id) ?? 0) }))
          .sort((a, b) => b.adj - a.adj || (a.id < b.id ? -1 : 1));
        const from = Math.min(offsets[i], Math.max(0, cand.length - n));
        const take = cand.slice(from, from + n);
        if (take.length < n) ok = false;
        for (const t of take) {
          chosen.add(t.id);
          picks.push(t);
        }
      }
      if (!ok) return out; // ما في قطع كفاية لتركيبة كاملة
      const key = recipeKey(picks.map((p) => p.id));
      if (!keys.has(key)) found = { picks, key };
      else offsets[attempt % shape.length] += 1; // نفس التركيبة: زحزح مكان
    }
    if (!found) return out;
    keys.add(found.key);
    for (const p of found.picks) used.set(p.id, (used.get(p.id) ?? 0) + 1);
    out.push({ pieceIds: found.picks.map((p) => p.id), key: found.key, score: Math.round(found.picks.reduce((a, p) => a + p.score, 0) / found.picks.length) });
  }
  return out;
}

export function createAssembler({ pool, jobs, types, config }) {
  const TYPES = types.types;
  const shape = Object.entries(TYPES).filter(([, t]) => !t.raw && Number.isInteger(t.perVideo) && t.perVideo > 0).map(([type, t]) => ({ type, n: t.perVideo }));

  const VIDEO = types.video; // شكل الرقم والكلمات من piecetypes.json (video)
  if (!VIDEO || typeof VIDEO.prefix !== 'string' || !Number.isInteger(VIDEO.digits) || typeof VIDEO.seriesLabel !== 'string') throw new Error('piecetypes.json: video ناقص (prefix, digits, seriesLabel)');
  /** رقم الفيديو بالمنتج: هو ترتيبه (rank)، من الموقع، ما بيتكرر ولا بينعطى مرة تانية (فهرس فريد على المنتج والترتيب) */
  const videoCode = (rank) => videoCodeOf(rank, VIDEO);
  const comboView = (r, pieces) => ({ id: r.id, product: r.product_code, rank: r.rank, videoNo: r.rank, code: videoCode(r.rank), batch: r.batch, score: r.score, state: r.state, jobId: r.job_id, pieces });
  /** ملف نصي صغير جنب الفيديو: رقمه وسلسلته وكل قطعة بترتيبها ونوعها (نفس الكلام اللي على بطاقته). */
  const sidecarOf = (v) => sidecarText(v, VIDEO);

  /** الأنواع اللي بتوقف عدد الفيديوهات (قدرتها الأقل) بأسمائها بالواجهة */
  const limitingOf = (pools, shape, caps, defs) => {
    const sizes = Object.fromEntries(shape.map(({ type }) => [type, pools[type].length]));
    return counts({ poolsAll: sizes, pools: sizes, shape, caps }).limiting.map((type) => ({ type, label: defs[type]?.label ?? type, have: sizes[type] }));
  };

  async function product(client, code) {
    if (typeof code !== 'string' || !CODE_RE.test(code)) throw err(BAD_INPUT, 'bad_product');
    const p = (await client.query('SELECT id, code FROM product WHERE lower(code) = lower($1)', [code])).rows[0];
    if (!p) throw err(NOT_FOUND, 'not_found');
    return p;
  }

  async function locked(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (!(await client.query('SELECT pg_try_advisory_xact_lock($1) AS ok', [LOCK_KEY])).rows[0].ok) throw err(CONFLICT, 'busy');
      const r = await fn(client);
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  return {
    /** خطّط تركيبات منتج لحد هدفه (bank.targetVideos) بقطعه الجاهزة. بيحفظها «مخطّطة»؛ ما بيعمل شغل. */
    plan: ({ product: code, acknowledge }, actor) =>
      locked(async (c) => {
        const p = await product(c, code);
        const [target, seriesSize, weight, neutral, caps, maxWithout] = await config.assembler();
        const have = (await c.query("SELECT count(*)::int AS n FROM combo WHERE product_id = $1 AND state <> 'canceled'", [p.id])).rows[0];
        const top = (await c.query('SELECT COALESCE(max(rank), 0)::int AS m FROM combo WHERE product_id = $1', [p.id])).rows[0].m;
        const missing = target - have.n;
        if (missing <= 0) return { planned: 0, total: have.n, target, reason: 'target_reached' };
        // بعد عدد دفعات انحكمت كلها (مسكّرة) بلا ولا ذهبية (إعداد) بنوقف ونسأل أحمد؛ هو بيكمّل بـacknowledge. المقارنة بالترتيب (rank) مش برقم الدفعة: حجم السلسلة ممكن يتغيّر.
        const decided = (await c.query("SELECT count(*)::int AS n FROM (SELECT batch FROM combo WHERE product_id = $1 AND rank > COALESCE((SELECT max(rank) FROM combo WHERE product_id = $1 AND state = 'golden'), 0) GROUP BY batch HAVING bool_and(state IN ('golden', 'closed', 'canceled')) AND bool_or(state = 'closed')) b", [p.id])).rows[0].n; // تقني: صفر = ما في ذهبية لسا
        if (decided >= maxWithout && acknowledge !== true) return { planned: 0, total: have.n, target, reason: 'ask_owner', batchesWithout: decided };
        const want = Math.min(missing, MAX_PLAN_PER_CALL);
        const pools = {};
        for (const { type } of shape) pools[type] = [];
        for (const r of (await c.query("SELECT id, type, score FROM piece WHERE product_id = $1 AND state = 'ready' AND clean IS DISTINCT FROM false AND type = ANY($2)", [p.id, shape.map((s) => s.type)])).rows) pools[r.type].push({ id: r.id, score: r.score });
        const usage = new Map((await c.query("SELECT cp.piece_id, count(*)::int AS n FROM combo_piece cp JOIN combo cb ON cb.id = cp.combo_id WHERE cb.product_id = $1 AND cb.state <> 'canceled' GROUP BY cp.piece_id", [p.id])).rows.map((r) => [r.piece_id, r.n]));
        const existing = new Set((await c.query("SELECT recipe_key FROM combo WHERE product_id = $1 AND state <> 'canceled'", [p.id])).rows.map((r) => r.recipe_key));
        const out = plan({ pools, shape, caps, usage, existingKeys: existing, count: want, neutral, weight });
        let rank = top;
        for (const o of out) {
          rank += 1;
          const batch = Math.ceil(rank / seriesSize);
          const id = (await c.query('INSERT INTO combo (product_id, recipe_key, rank, batch, score, made_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [p.id, o.key, rank, batch, Math.min(o.score, SCORE_MAX), actor])).rows[0].id;
          for (let i = 0; i < o.pieceIds.length; i += 1) await c.query('INSERT INTO combo_piece (combo_id, pos, piece_id) VALUES ($1, $2, $3)', [id, i + 1, o.pieceIds[i]]); // تقني: ترتيب القطعة من 1
        }
        if (out.length) await recordEvent(c, { actor, verb: 'combo.plan', entity: 'combo', entityId: '', summary: `${out.length} combos ${p.code}` });
        const notEnough = out.length < want;
        return { planned: out.length, total: have.n + out.length, target, ...(notEnough ? { reason: 'not_enough_pieces', limiting: limitingOf(pools, shape, caps, TYPES) } : want < missing ? { reason: 'call_limit' } : {}) };
      }),

    /** بيبعت السلسلة الجاية (أول bank.seriesSize مخطّطة بالترتيب) لشغلات مونتاج. expectJobs = كم شغلة شافها أحمد: لو أكتر منها ما بينفّذ. */
    queue: ({ product: code, expectJobs }, actor) => {
      if (!Number.isInteger(expectJobs) || expectJobs < 0) return Promise.reject(err(BAD_INPUT, 'expect_required'));
      return locked(async (c) => {
        const p = await product(c, code);
        const [, seriesSize] = await config.assembler();
        // تركيبة مخطّطة فيها قطعة انسحبت: بتنلغى (الخطة الجاية بتعوّضها) بدل ما نبعتها للمونتاج
        await c.query("UPDATE combo SET state = 'canceled' WHERE product_id = $1 AND state = 'planned' AND EXISTS (SELECT 1 FROM combo_piece cp JOIN piece pc ON pc.id = cp.piece_id WHERE cp.combo_id = combo.id AND pc.state <> 'ready')", [p.id]);
        const next = (await c.query("SELECT id, rank, batch FROM combo WHERE product_id = $1 AND state = 'planned' ORDER BY rank LIMIT $2 FOR UPDATE", [p.id, Math.min(seriesSize, MAX_JOBS_PER_CALL)])).rows;
        if (next.length > expectJobs) throw err(CONFLICT, 'changed');
        let queued = 0;
        for (const cb of next) {
          // نفس المعاملة (c): الشغلة وحالة التركيبة بيثبتوا أو بيرجعوا مع بعض
          const job = await jobs.put({ type: 'montage', ref: `combo-${p.code}-${cb.rank}`.slice(0, 100), payload: { product: p.code, rank: cb.rank, batch: cb.batch } }, actor, c); // تقني: طول المرجع الأقصى
          const u = await c.query("UPDATE combo SET state = 'queued', job_id = $2 WHERE id = $1 AND state = 'planned'", [cb.id, job.id]);
          if (u.rowCount !== 1) throw err(CONFLICT, 'changed');
          queued += 1;
        }
        if (queued) await recordEvent(c, { actor, verb: 'combo.queue', entity: 'combo', entityId: '', summary: `${queued} montage ${p.code}` });
        return { queued };
      });
    },

    async list({ product: code, state, limit, newest } = {}) {
      if (code !== undefined && code !== null && code !== '' && (typeof code !== 'string' || !CODE_RE.test(code))) throw err(BAD_INPUT, 'bad_product');
      if (state !== undefined && state !== null && state !== '' && !['planned', 'queued', 'review', 'done', 'golden', 'closed', 'canceled', 'live'].includes(state)) throw err(BAD_INPUT, 'bad_state');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : 50; // تقني: العدد الافتراضي
      const rows = (await pool.query("SELECT cb.*, pr.code AS product_code FROM combo cb JOIN product pr ON pr.id = cb.product_id WHERE ($1::text IS NULL OR lower(pr.code) = lower($1)) AND ($2::text IS NULL OR cb.state = $2 OR ($2 = 'live' AND cb.state <> 'canceled')) ORDER BY pr.code, CASE WHEN $4 THEN -cb.rank ELSE cb.rank END LIMIT $3", [code || null, state || null, n, newest === true])).rows; // live = غير الملغية؛ newest = الأحدث أول
      return rows.map((r) => comboView(r, undefined));
    },

    /** التلات أعداد لمنتج (كل الاحتمالات · اللي إلها معنى · بلا تكرار) والنوع اللي بيحدّد العدد؛ قراءة بس. */
    async counts({ product: code }) {
      const c = await pool.connect();
      try {
        const p = await product(c, code);
        const [, , , , caps] = await config.assembler();
        const typesList = shape.map((x) => x.type);
        const poolsAll = {};
        const pools = {};
        for (const t of typesList) {
          poolsAll[t] = 0;
          pools[t] = 0;
        }
        for (const r of (await c.query("SELECT type, count(*)::int AS n, count(*) FILTER (WHERE clean IS DISTINCT FROM false)::int AS ok FROM piece WHERE product_id = $1 AND state = 'ready' AND type = ANY($2) GROUP BY type", [p.id, typesList])).rows) {
          poolsAll[r.type] = r.n;
          pools[r.type] = r.ok;
        }
        const r = counts({ poolsAll, pools, shape, caps });
        return { product: p.code, all: r.all, meaningful: r.meaningful, noRepeat: r.noRepeat, limiting: r.limiting.map((type) => ({ type, label: TYPES[type]?.label ?? type, have: pools[type] })), perType: r.capacity.map((x) => ({ type: x.type, label: TYPES[x.type]?.label ?? x.type, perVideo: TYPES[x.type].perVideo, have: pools[x.type], haveAll: poolsAll[x.type], cap: caps[x.type], capacity: x.capacity })) };
      } finally {
        c.release();
      }
    },

    /** حكم أحمد على فيديو شافه («تم»): worked ← ذهبية (بطاقتها فيها مسارها)، failed ← مسكّرة (مفتاحها محجوز فما بتنجرّب مرة تانية). */
    async verdict({ id, verdict }, actor) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      const to = verdict === 'worked' ? 'golden' : verdict === 'failed' ? 'closed' : null;
      if (to === null) throw err(BAD_INPUT, 'bad_verdict');
      const client = await pool.connect();
      try {
        await client.query('BEGIN'); // الحكم وسجلّه سوا
        const r = (await client.query("UPDATE combo SET state = $2, verdict_at = now(), verdict_by = $3 WHERE id = $1 AND state = 'done' RETURNING id, product_id, rank", [id, to, actor])).rows[0];
        if (!r) {
          const cur = (await client.query('SELECT state FROM combo WHERE id = $1', [id])).rows[0];
          if (!cur) throw err(NOT_FOUND, 'not_found');
          throw err(CONFLICT, cur.state === 'golden' || cur.state === 'closed' ? 'already_judged' : 'not_watched'); // لازم يكون «تم» (انشاف) أول، والحكم مرة وحدة
        }
        await recordEvent(client, { actor, verb: `combo.${to}`, entity: 'combo', entityId: id, summary: `rank ${r.rank}` });
        await client.query('COMMIT');
        return { id, state: to };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    /** تركيبة وحدة بقطعها بالترتيب (مسار الذهبية مكتوب عليها). */
    async get(id) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      const cb = (await pool.query('SELECT cb.*, pr.code AS product_code FROM combo cb JOIN product pr ON pr.id = cb.product_id WHERE cb.id = $1', [id])).rows[0];
      if (!cb) throw err(NOT_FOUND, 'not_found');
      const pieces = (await pool.query('SELECT cp.pos, p.id, p.seq, p.type, p.source, p.name FROM combo_piece cp JOIN piece p ON p.id = cp.piece_id WHERE cp.combo_id = $1 ORDER BY cp.pos', [id])).rows;
      return { ...comboView(cb, pieces.map((r) => ({ pos: r.pos, id: r.id, code: `P${r.seq}`, type: r.type, label: TYPES[r.type]?.label ?? r.type, source: r.source, sourceLabel: types.sources?.[r.source] ?? r.source, name: r.name ?? null }))), verdictAt: cb.verdict_at ?? null };
    },

    /** إلغاء تركيبة (بتتحرّر قطعها): المخطّطة، أو المنطلقة اللي شغلتها انلغت. */
    async cancel(id, actor) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      // المخطّطة بتنلغى؛ والمنطلقة بس لو شغلتها انلغت أو انحذفت (عشان ما تضل بتحسب على الهدف وعلى استخدام قطعها)
      const r = (await pool.query("UPDATE combo SET state = 'canceled' WHERE id = $1 AND (state = 'planned' OR (state = 'queued' AND (job_id IS NULL OR EXISTS (SELECT 1 FROM job j WHERE j.id = combo.job_id AND j.status = 'canceled')))) RETURNING id", [id])).rows[0];
      if (!r) throw err(NOT_FOUND, 'not_found');
      await recordEvent(pool, { actor, verb: 'combo.cancel', entity: 'combo', entityId: id, summary: 'planned' });
      return { id, state: 'canceled' };
    },

    /** «تم»: أحمد شاف الفيديو (من «بيستنى مشاهدة»). id واحدة أو كل تركيبات منتج (expect = كم شافها). */
    async watched({ id, product: code, expect }, actor) {
      if (id !== undefined) {
        if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
        const r = (await pool.query("UPDATE combo SET state = 'done' WHERE id = $1 AND state = 'review' RETURNING id", [id])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await recordEvent(pool, { actor, verb: 'combo.watched', entity: 'combo', entityId: id, summary: 'done' });
        return { id, state: 'done' };
      }
      if (!Number.isInteger(expect) || expect < 0) throw err(BAD_INPUT, 'expect_required');
      return locked(async (c) => {
        const p = await product(c, code);
        const ids = (await c.query("SELECT id FROM combo WHERE product_id = $1 AND state = 'review' FOR UPDATE", [p.id])).rows.map((r) => r.id);
        if (ids.length > expect) throw err(CONFLICT, 'changed');
        if (ids.length) await c.query("UPDATE combo SET state = 'done' WHERE id = ANY($1)", [ids]);
        if (ids.length) await recordEvent(c, { actor, verb: 'combo.watched', entity: 'combo', entityId: '', summary: `${ids.length} ${p.code}` });
        return { watched: ids.length };
      });
    },

    /** آخذ شغلة مونتاج شغّالة (assembles بـjobtypes.json) بيشوف قطع تركيبتها بالترتيب (روابط الدرايف). */
    async forJob({ jobId }, actor) {
      if (typeof jobId !== 'string' || !UUID.test(jobId)) throw err(NOT_FOUND, 'not_found');
      const j = (await pool.query('SELECT type, status, taken_by FROM job WHERE id = $1', [jobId])).rows[0];
      if (!j) throw err(NOT_FOUND, 'not_found');
      if (!jobs.assembles(j.type)) throw err(BAD_INPUT, 'not_an_assemble_job');
      if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
      // الربط من combo.job_id (مش من حمولة الشغلة): معرّف uuid أحياناً بيشبه رقم تلفون وبيرفضه فحص بيانات الزبون
      const cb = (await pool.query('SELECT cb.*, pr.code AS product_code FROM combo cb JOIN product pr ON pr.id = cb.product_id WHERE cb.job_id = $1', [jobId])).rows[0];
      if (!cb) throw err(NOT_FOUND, 'not_found');
      const cid = cb.id;
      const pieces = (await pool.query('SELECT cp.pos, p.state, p.id, p.seq, p.type, p.source, p.name, p.description, p.spoken_text, p.shot_desc, p.from_ms, p.to_ms, p.duration_ms, p.drive_url FROM combo_piece cp JOIN piece p ON p.id = cp.piece_id WHERE cp.combo_id = $1 ORDER BY cp.pos', [cid])).rows;
      if (pieces.some((r) => r.state !== 'ready')) throw err(CONFLICT, 'piece_retired'); // قطعة انسحبت من البنك بعد الخطة
      const v = comboView(cb, pieces.map((r) => ({ pos: r.pos, id: r.id, code: `P${r.seq}`, type: r.type, label: TYPES[r.type]?.label ?? r.type, source: r.source, sourceLabel: types.sources?.[r.source] ?? r.source, name: r.name ?? null, description: r.description ?? null, spokenText: r.spoken_text ?? null, shotDesc: r.shot_desc ?? null, fromMs: r.from_ms, toMs: r.to_ms, durationMs: r.duration_ms, driveUrl: r.drive_url })));
      return { ...v, sidecar: sidecarOf(v) };
    },

    /** درجة قطعة 0-100 (أحمد/الحكم لاحقاً)؛ null = محايدة. */
    async score(id, value, actor) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      if (value !== null && (!Number.isInteger(value) || value < 0 || value > SCORE_MAX)) throw err(BAD_INPUT, 'bad_score');
      const r = (await pool.query("UPDATE piece SET score = $2 WHERE id = $1 AND state = 'ready' RETURNING id", [id, value])).rows[0];
      if (!r) throw err(NOT_FOUND, 'not_found');
      await recordEvent(pool, { actor, verb: 'piece.score', entity: 'piece', entityId: id, summary: String(value) });
      return { id, score: value };
    },
  };
}
