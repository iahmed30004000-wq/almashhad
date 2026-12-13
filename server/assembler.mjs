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

/**
 * pools: { type: [{ id, score|null }] }  ·  shape: [{ type, n }] بترتيب ظهورها بالفيديو  ·  caps: { type: أقصى استخدام للقطعة }
 * usage: Map(pieceId → كم تركيبة فعّالة بتستعملها)  ·  existingKeys: Set(recipe_key)  ·  count: كم تركيبة بدنا
 * الاختيار: لكل مكان بالتركيبة أعلى (درجة − وزن التنويع × مرات الاستخدام)؛ القطعة اللي وصلت سقفها ما بتنختار (الهوك سقفه 1).
 * تركيبة مكرّرة ← بنزحزح الاختيار بمكان ثاني. بيرجّع [{ pieceIds, score }] بالترتيب (الأفضل أول).
 */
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

  const comboView = (r, pieces) => ({ id: r.id, product: r.product_code, rank: r.rank, batch: r.batch, score: r.score, state: r.state, jobId: r.job_id, pieces });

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
    plan: ({ product: code }, actor) =>
      locked(async (c) => {
        const p = await product(c, code);
        const [target, seriesSize, weight, neutral, caps] = await config.assembler();
        const have = (await c.query("SELECT count(*)::int AS n FROM combo WHERE product_id = $1 AND state <> 'canceled'", [p.id])).rows[0];
        const top = (await c.query('SELECT COALESCE(max(rank), 0)::int AS m FROM combo WHERE product_id = $1', [p.id])).rows[0].m;
        const missing = target - have.n;
        if (missing <= 0) return { planned: 0, total: have.n, target, reason: 'target_reached' };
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
        return { planned: out.length, total: have.n + out.length, target, ...(out.length < want ? { reason: 'not_enough_pieces' } : want < missing ? { reason: 'call_limit' } : {}) };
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

    async list({ product: code, state, limit } = {}) {
      if (code !== undefined && code !== null && code !== '' && (typeof code !== 'string' || !CODE_RE.test(code))) throw err(BAD_INPUT, 'bad_product');
      if (state !== undefined && state !== null && state !== '' && !['planned', 'queued', 'review', 'done', 'canceled'].includes(state)) throw err(BAD_INPUT, 'bad_state');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : 50; // تقني: العدد الافتراضي
      const rows = (await pool.query('SELECT cb.*, pr.code AS product_code FROM combo cb JOIN product pr ON pr.id = cb.product_id WHERE ($1::text IS NULL OR lower(pr.code) = lower($1)) AND ($2::text IS NULL OR cb.state = $2) ORDER BY pr.code, cb.rank LIMIT $3', [code || null, state || null, n])).rows;
      return rows.map((r) => comboView(r, undefined));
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
      const pieces = (await pool.query('SELECT cp.pos, p.state, p.id, p.type, p.source, p.name, p.from_ms, p.to_ms, p.duration_ms, p.drive_url FROM combo_piece cp JOIN piece p ON p.id = cp.piece_id WHERE cp.combo_id = $1 ORDER BY cp.pos', [cid])).rows;
      if (pieces.some((r) => r.state !== 'ready')) throw err(CONFLICT, 'piece_retired'); // قطعة انسحبت من البنك بعد الخطة
      return comboView(cb, pieces.map((r) => ({ pos: r.pos, id: r.id, type: r.type, label: TYPES[r.type]?.label ?? r.type, source: r.source, name: r.name ?? null, fromMs: r.from_ms, toMs: r.to_ms, durationMs: r.duration_ms, driveUrl: r.drive_url })));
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
