// بنك القطع: القطعة (هوك، لقطة دخيلة، فيديو منتج، شرح، نهاية، CTA، أو فيديو خام) بتتسجّل من شغلة قص (حقيقية) أو لقطات (ذكاء اصطناعي).
// المصدر بيتحدّد من نوع الشغلة (jobtypes.json: produces) مش من كلام المنفّذ؛ النوع لازم يكون من piecetypes.json ومسموح لهالمصدر.
import { recordEvent } from './events.mjs';
import { looksPhone } from './jobs.mjs';
import { fileIdOf } from './google.mjs';

const NOT_FOUND = 404; // تقني: رمز HTTP
const BAD_INPUT = 422; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const MAX_MS = 6 * 60 * 60 * 1000; // تقني: أقصى موضع قص (6 ساعات بالميلي ثانية)
const NAME_MAX = 120; // تقني: أقصى طول لاسم القطعة (نفس قيد العمود)
const MAX_PER_JOB = 200; // تقني: أقصى قطع تتسجّل من شغلة وحدة (حماية من حلقة)
const MAX_LIST = 200; // تقني: أقصى عدد بالقائمة
const DEFAULT_LIST = 50; // تقني: العدد الافتراضي بالقائمة
const DESC_MAX = 600; // تقني: أقصى طول للوصف ووصف اللقطة (نفس قيد العمود)
const SPOKEN_MAX = 2000; // تقني: أقصى طول للنص المسموع (نفس قيد العمود)
const FP_RE = /^[0-9a-f]{8,128}$/; // تقني: بصمة الصورة hex من المنفّذ (نفس قيد العمود)
const TEXT_PRE = 4; // تقني: فحص الطول قبل التنضيف (حروف مركّبة بتزيد الطول)

/** اسم القطعة: نص قصير نظيف، ما بيشبه رقم تلفون ولا فيه رموز تحكّم */
const cleanName = (n) => {
  if (n === undefined || n === null) return null;
  if (typeof n !== 'string' || n.length > NAME_MAX * 4) throw err(BAD_INPUT, 'bad_name'); // تقني: الفحص الأولي قبل التنضيف (حروف مركّبة)
  const v = n.toWellFormed().normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!v || Array.from(v).length > NAME_MAX) throw err(BAD_INPUT, 'bad_name');
  if (looksPhone(v)) throw err(BAD_INPUT, 'customer_data');
  return v;
};
/** نص وصفي (وصف، كلام، وصف لقطة): نظيف، ما بيشبه رقم تلفون ولا فيه رموز تحكّم؛ الأسطر بتضل. */
const cleanText = (v, max, code) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || v.length > max * TEXT_PRE) throw err(BAD_INPUT, code);
  const t = v.toWellFormed().normalize('NFKC').replace(/[^\S\n]+/g, ' ').replace(/\p{Cf}/gu, '').replace(/\p{Cc}/gu, (c) => (c === '\n' ? c : ' ')).replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!t || Array.from(t).length > max) throw err(BAD_INPUT, code);
  if (looksPhone(t)) throw err(BAD_INPUT, 'customer_data');
  return t;
};
const cleanFlag = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'boolean') throw err(BAD_INPUT, 'bad_clean');
  return v;
};
const cleanFp = (v) => {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || !FP_RE.test(v.toLowerCase())) throw err(BAD_INPUT, 'bad_fingerprint');
  return v.toLowerCase();
};
const err = (status, error) => Object.assign(new Error(error), { status });
/** نفس الملف بروابط مختلفة (?usp=sharing، #…) = نفس القطعة: بنشيل الاستعلام والجزء لروابط /d/<id> */
const normDrive = (u) => {
  const x = new URL(u);
  x.hash = '';
  if (/\/d\/[^/]+/.test(x.pathname)) x.search = '';
  return x.href;
};

export function createPieces({ pool, jobs, types }) {
  const TYPES = types.types;
  const SOURCES = types.sources;
  const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

  const view = (r, withSpoken = true) => ({
    id: r.id,
    seq: r.seq === undefined ? null : Number(r.seq),
    code: r.seq === undefined ? null : `P${r.seq}`,
    product: r.product_code ?? null,
    type: r.type,
    label: TYPES[r.type]?.label ?? r.type,
    source: r.source,
    state: r.state,
    sourceRef: r.source_ref,
    fromMs: r.from_ms,
    toMs: r.to_ms,
    name: r.name ?? null,
    durationMs: r.duration_ms,
    driveUrl: r.drive_url,
    jobId: r.job_id,
    uses: r.uses,
    description: r.description ?? null,
    ...(withSpoken ? { spokenText: r.spoken_text ?? null } : {}), // القائمة بلا النص المسموع (طويل)؛ بيطلع مع القطعة الوحدة
    shotDesc: r.shot_desc ?? null,
    clean: r.clean ?? null,
    driveFileId: r.drive_file_id ?? null,
    createdAt: r.created_at,
  });
  const SELECT = 'SELECT p.*, pr.code AS product_code FROM piece p LEFT JOIN product pr ON pr.id = p.product_id';

  const int = (v, name) => {
    if (v === undefined || v === null) return null;
    if (!Number.isInteger(v) || v < 0 || v > MAX_MS) throw err(BAD_INPUT, `bad_${name}`);
    return v;
  };

  return {
    types: () => Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { label: v.label, sources: v.sources, raw: Boolean(v.raw) }])),
    sources: () => ({ ...SOURCES }),

    /** قطعة من شغلة المنفّذ الشغّالة: المصدر من نوع الشغلة، والمنتج من payload.product أو من الطلب (لازم يكون موجود). */
    async add({ jobId, type, fromMs, toMs, durationMs, driveUrl, product, sourceRef, name, description, spokenText, shotDesc, clean, fingerprint }, actor) {
      if (typeof jobId !== 'string' || !UUID.test(jobId)) throw err(NOT_FOUND, 'not_found');
      if (!has(TYPES, type)) throw err(BAD_INPUT, 'bad_piece_type');
      const nm = cleanName(name);
      const desc = cleanText(description, DESC_MAX, 'bad_description');
      const spoken = cleanText(spokenText, SPOKEN_MAX, 'bad_spoken_text');
      const shot = cleanText(shotDesc, DESC_MAX, 'bad_shot_desc');
      const isClean = cleanFlag(clean);
      const fp = cleanFp(fingerprint);
      const checked = jobs.driveUrl(driveUrl);
      if (!checked) throw err(BAD_INPUT, 'drive_url_required');
      const url = normDrive(checked);
      const from = int(fromMs, 'from_ms');
      const to = int(toMs, 'to_ms');
      if ((from === null) !== (to === null) || (to !== null && to <= from)) throw err(BAD_INPUT, 'bad_range');
      if (sourceRef !== undefined && sourceRef !== null && (typeof sourceRef !== 'string' || !REF_RE.test(sourceRef) || looksPhone(sourceRef))) throw err(BAD_INPUT, 'bad_source_ref');
      if (durationMs !== undefined && durationMs !== null && (!Number.isInteger(durationMs) || durationMs <= 0 || durationMs > MAX_MS)) throw err(BAD_INPUT, 'bad_duration_ms');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const j = (await client.query('SELECT type, status, taken_by, payload FROM job WHERE id = $1 FOR UPDATE', [jobId])).rows[0];
        if (!j) throw err(NOT_FOUND, 'not_found');
        const src = jobs.produces(j.type);
        if (!src) throw err(BAD_INPUT, 'not_a_piece_job');
        if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
        if (!TYPES[type].sources.includes(src)) throw err(BAD_INPUT, 'source_not_allowed');
        const jobCode = j.payload?.product ?? null;
        if (jobCode !== null && product !== undefined && product !== null && String(product).toLowerCase() !== String(jobCode).toLowerCase()) throw err(BAD_INPUT, 'product_mismatch');
        const wantCode = jobCode ?? product ?? null;
        let productId = null;
        let code = null;
        if (wantCode !== null) {
          if (typeof wantCode !== 'string' || !CODE_RE.test(wantCode)) throw err(BAD_INPUT, 'bad_product');
          const pr = (await client.query('SELECT id, code FROM product WHERE lower(code) = lower($1)', [wantCode])).rows[0];
          if (!pr) throw err(BAD_INPUT, 'unknown_product');
          productId = pr.id;
          code = pr.code;
        }
        const n = (await client.query('SELECT count(*)::int AS n FROM piece WHERE job_id = $1', [jobId])).rows[0].n;
        if (n >= MAX_PER_JOB) throw err(BAD_INPUT, 'too_many_pieces');
        const payloadRef = j.payload?.source ?? null;
        if (payloadRef !== null && (typeof payloadRef !== 'string' || !REF_RE.test(payloadRef) || looksPhone(payloadRef))) throw err(BAD_INPUT, 'bad_source_ref'); // ما بنسكّت عن مصدر تالف: فحص التكرار بيعتمد عليه
        const ref = sourceRef ?? payloadRef;
        // قطعة حقيقية مقصوصة (مش خام): لازم مدى ومصدر، وإلا ما في قفل تكرار
        if (src === 'real' && !TYPES[type].raw && (from === null || ref === null)) throw err(BAD_INPUT, 'cut_needs_range_and_source');
        const dur = to !== null ? to - from : (durationMs ?? null);
        const fileId = fileIdOf(url);
        // نفس الملف (معرّف الدرايف) أو نفس بصمة الصورة عند نفس المنتج: بنرفض وبنسمّي الأولى. القفل بيمنع كاتبين بنفس اللحظة من تجاوز الفحص.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`piece:${productId ?? 'general'}`]);
        if (fileId !== null || fp !== null) {
          const dup = (await client.query("SELECT seq FROM piece WHERE state = 'ready' AND product_id IS NOT DISTINCT FROM $1 AND (($2::text IS NOT NULL AND drive_file_id = $2) OR ($3::text IS NOT NULL AND fingerprint = $3)) ORDER BY seq LIMIT 1", [productId, fileId, fp])).rows[0];
          if (dup) throw err(CONFLICT, `duplicate_piece:P${dup.seq}`);
        }
        let row;
        await client.query('SAVEPOINT add_piece');
        try {
          row = (await client.query('INSERT INTO piece (product_id, type, source, source_ref, from_ms, to_ms, duration_ms, drive_url, job_id, made_by, name, description, spoken_text, shot_desc, clean, drive_file_id, fingerprint) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING *', [productId, type, src, ref, from, to, dur, url, jobId, actor, nm, desc, spoken, shot, isClean, fileId, fp])).rows[0];
        } catch (e) {
          if (e.code === '23505') {
            await client.query('ROLLBACK TO SAVEPOINT add_piece');
            const same = (await client.query("SELECT seq FROM piece WHERE state = 'ready' AND drive_url = $1", [url])).rows[0];
            throw err(CONFLICT, same ? `duplicate_piece:P${same.seq}` : 'duplicate_piece'); // نفس الملف أو نفس القص
          }
          throw e;
        }
        await recordEvent(client, { actor, verb: 'piece.add', entity: 'piece', entityId: row.id, summary: `${type} ${src}${code ? ` ${code}` : ''}` });
        await client.query('COMMIT');
        return view({ ...row, product_code: code });
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    /** شغلة «تصنيف وتسمية» (classifies بـjobtypes.json) بتحط اسم القطعة وبتصحّح نوعها. القطعة جاهزة ومنتجها نفس منتج الشغلة (لو الشغلة إلها منتج). */
    async classify({ jobId, pieceId, name, type, description, spokenText, shotDesc, clean }, actor) {
      if (typeof jobId !== 'string' || !UUID.test(jobId) || typeof pieceId !== 'string' || !UUID.test(pieceId)) throw err(NOT_FOUND, 'not_found');
      const nm = cleanName(name);
      if (type !== undefined && type !== null && !has(TYPES, type)) throw err(BAD_INPUT, 'bad_piece_type');
      const desc = cleanText(description, DESC_MAX, 'bad_description');
      const spoken = cleanText(spokenText, SPOKEN_MAX, 'bad_spoken_text');
      const shot = cleanText(shotDesc, DESC_MAX, 'bad_shot_desc');
      const isClean = cleanFlag(clean);
      if (nm === null && (type === undefined || type === null) && desc === null && spoken === null && shot === null && isClean === null) throw err(BAD_INPUT, 'nothing_to_change');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const j = (await client.query('SELECT type, status, taken_by, payload FROM job WHERE id = $1 FOR UPDATE', [jobId])).rows[0];
        if (!j) throw err(NOT_FOUND, 'not_found');
        if (!jobs.classifies(j.type)) throw err(BAD_INPUT, 'not_a_classify_job');
        if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
        const p = (await client.query(`${SELECT} WHERE p.id = $1 FOR UPDATE OF p`, [pieceId])).rows[0];
        if (!p || p.state !== 'ready') throw err(NOT_FOUND, 'not_found');
        const jobCode = j.payload?.product ?? null;
        // شغلة بمنتج ← قطع منتجها بس؛ شغلة بلا منتج ← قطع «عام» بس (نفس اللي بتشوفه pieces_to_classify)
        if (jobCode === null ? p.product_code !== null : p.product_code === null || String(jobCode).toLowerCase() !== p.product_code.toLowerCase()) throw err(BAD_INPUT, 'product_mismatch');
        if (nm !== null && p.name !== null) throw err(CONFLICT, 'already_named'); // ما بنكتب فوق اسم موجود
        // نفس القاعدة لباقي الحقول: بتنكتب مرة، وما بنكتب فوق قيمة موجودة
        if ((desc !== null && p.description !== null) || (spoken !== null && p.spoken_text !== null) || (shot !== null && p.shot_desc !== null) || (isClean !== null && p.clean !== null)) throw err(CONFLICT, 'already_set');
        const newType = type ?? p.type;
        if (!TYPES[newType].sources.includes(p.source)) throw err(BAD_INPUT, 'source_not_allowed');
        // نفس قاعدة add: القطعة الحقيقية المقصوصة لازم مدى ومصدر (وإلا ما في قفل تكرار)
        if (p.source === 'real' && !TYPES[newType].raw && (p.from_ms === null || p.source_ref === null)) throw err(BAD_INPUT, 'cut_needs_range_and_source');
        let row;
        try {
          row = (await client.query('UPDATE piece SET name = COALESCE($2, name), type = $3, description = COALESCE($4, description), spoken_text = COALESCE($5, spoken_text), shot_desc = COALESCE($6, shot_desc), clean = COALESCE($7, clean) WHERE id = $1 RETURNING *', [pieceId, nm, newType, desc, spoken, shot, isClean])).rows[0];
        } catch (e) {
          if (e.code === '23505') throw err(CONFLICT, 'duplicate_piece'); // النوع الجديد بيتصادم مع قطعة بنفس القص
          throw e;
        }
        if (isClean === false) await client.query("UPDATE combo SET state = 'canceled' WHERE state = 'planned' AND id IN (SELECT combo_id FROM combo_piece WHERE piece_id = $1)", [pieceId]); // غير نظيفة: خطط مخطّطة فيها القطعة بتنلغى (متل السحب)
        await recordEvent(client, { actor, verb: 'piece.classify', entity: 'piece', entityId: pieceId, summary: `${p.type}${newType !== p.type ? ` -> ${newType}` : ''}${nm ? ' named' : ''}${desc || spoken || shot || isClean !== null ? ' described' : ''}` });
        await client.query('COMMIT');
        return view({ ...row, product_code: p.product_code });
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    /** القطع الجاهزة بلا اسم لمنتج شغلة التصنيف اللي أخدها المنفّذ (أو «عام» لو الشغلة بلا منتج): الشغلة بتشوف هاي بس، مش البنك كله. */
    async toClassify({ jobId }, actor) {
      if (typeof jobId !== 'string' || !UUID.test(jobId)) throw err(NOT_FOUND, 'not_found');
      const j = (await pool.query('SELECT type, status, taken_by, payload FROM job WHERE id = $1', [jobId])).rows[0];
      if (!j) throw err(NOT_FOUND, 'not_found');
      if (!jobs.classifies(j.type)) throw err(BAD_INPUT, 'not_a_classify_job');
      if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
      const code = j.payload?.product ?? null;
      const rows = (await pool.query(`${SELECT} WHERE p.state = 'ready' AND p.name IS NULL AND ($1::text IS NULL AND p.product_id IS NULL OR lower(pr.code) = lower($1)) ORDER BY p.created_at, p.id LIMIT $2`, [typeof code === 'string' ? code : null, DEFAULT_LIST])).rows;
      return rows.map((r) => ({ id: r.id, code: `P${r.seq}`, type: r.type, label: TYPES[r.type]?.label ?? r.type, source: r.source, sourceRef: r.source_ref, fromMs: r.from_ms, toMs: r.to_ms, durationMs: r.duration_ms, driveUrl: r.drive_url }));
    },

    async list({ product, type, source, state, limit } = {}) {
      if (type !== undefined && type !== null && type !== '' && !has(TYPES, type)) throw err(BAD_INPUT, 'bad_piece_type');
      if (source !== undefined && source !== null && source !== '' && !has(SOURCES, source)) throw err(BAD_INPUT, 'bad_source');
      if (state !== undefined && state !== null && state !== '' && state !== 'ready' && state !== 'retired') throw err(BAD_INPUT, 'bad_state');
      if (product !== undefined && product !== null && product !== '' && (typeof product !== 'string' || (product !== '_general' && !CODE_RE.test(product)))) throw err(BAD_INPUT, 'bad_product');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : DEFAULT_LIST;
      const general = product === '_general';
      const rows = (
        await pool.query(`${SELECT} WHERE ($1::text IS NULL OR lower(pr.code) = lower($1)) AND (NOT $2 OR p.product_id IS NULL) AND ($3::text IS NULL OR p.type = $3) AND ($4::text IS NULL OR p.source = $4) AND ($5::text IS NULL OR p.state = $5) ORDER BY p.created_at DESC, p.id LIMIT $6`, [general || !product ? null : product, general, type || null, source || null, state || null, n]) // تقني: ترتيب المعاملات بالاستعلام
      ).rows;
      return rows.map((r) => view(r, false));
    },

    /** عدد القطع الجاهزة لكل منتج (null = «عام») ونوع ومصدر. */
    async summary() {
      const rows = (await pool.query(`SELECT pr.code AS product, p.type, p.source, count(*)::int AS n FROM piece p LEFT JOIN product pr ON pr.id = p.product_id WHERE p.state = 'ready' AND p.clean IS DISTINCT FROM false GROUP BY pr.code, p.type, p.source ORDER BY pr.code NULLS FIRST, p.type, p.source`)).rows;
      return rows;
    },

    async retire(id, actor) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = (await client.query("UPDATE piece SET state = 'retired' WHERE id = $1 AND state = 'ready' RETURNING type, source", [id])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await client.query("UPDATE combo SET state = 'canceled' WHERE state = 'planned' AND id IN (SELECT combo_id FROM combo_piece WHERE piece_id = $1)", [id]); // خطط مخطّطة فيها القطعة بتنلغى
        await recordEvent(client, { actor, verb: 'piece.retire', entity: 'piece', entityId: id, summary: `${r.type} ${r.source}` });
        await client.query('COMMIT');
        return { id, state: 'retired' };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
