// بنك القطع: القطعة (هوك، لقطة دخيلة، فيديو منتج، شرح، نهاية، CTA، أو فيديو خام) بتتسجّل من شغلة قص (حقيقية) أو لقطات (ذكاء اصطناعي).
// المصدر بيتحدّد من نوع الشغلة (jobtypes.json: produces) مش من كلام المنفّذ؛ النوع لازم يكون من piecetypes.json ومسموح لهالمصدر.
import { recordEvent } from './events.mjs';
import { looksPhone } from './jobs.mjs';

const NOT_FOUND = 404; // تقني: رمز HTTP
const BAD_INPUT = 422; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const MAX_MS = 6 * 60 * 60 * 1000; // تقني: أقصى موضع قص (6 ساعات بالميلي ثانية)
const MAX_PER_JOB = 200; // تقني: أقصى قطع تتسجّل من شغلة وحدة (حماية من حلقة)
const MAX_LIST = 200; // تقني: أقصى عدد بالقائمة
const DEFAULT_LIST = 50; // تقني: العدد الافتراضي بالقائمة
const MAX_PRODUCTS_SUMMARY = 500; // تقني: أقصى منتجات بجدول الملخّص

const err = (status, error) => Object.assign(new Error(error), { status });

export function createPieces({ pool, jobs, types }) {
  const TYPES = types.types;
  const SOURCES = types.sources;
  const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

  const view = (r) => ({
    id: r.id,
    product: r.product_code ?? null,
    type: r.type,
    label: TYPES[r.type]?.label ?? r.type,
    source: r.source,
    state: r.state,
    sourceRef: r.source_ref,
    fromMs: r.from_ms,
    toMs: r.to_ms,
    driveUrl: r.drive_url,
    jobId: r.job_id,
    uses: r.uses,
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
    async add({ jobId, type, fromMs, toMs, driveUrl, product, sourceRef }, actor) {
      if (typeof jobId !== 'string' || !UUID.test(jobId)) throw err(NOT_FOUND, 'not_found');
      if (!has(TYPES, type)) throw err(BAD_INPUT, 'bad_piece_type');
      const url = jobs.driveUrl(driveUrl);
      if (!url) throw err(BAD_INPUT, 'drive_url_required');
      const from = int(fromMs, 'from_ms');
      const to = int(toMs, 'to_ms');
      if ((from === null) !== (to === null) || (to !== null && to <= from)) throw err(BAD_INPUT, 'bad_range');
      if (sourceRef !== undefined && sourceRef !== null && (typeof sourceRef !== 'string' || !REF_RE.test(sourceRef) || looksPhone(sourceRef))) throw err(BAD_INPUT, 'bad_source_ref');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const j = (await client.query('SELECT type, status, taken_by, payload FROM job WHERE id = $1 FOR UPDATE', [jobId])).rows[0];
        if (!j) throw err(NOT_FOUND, 'not_found');
        const src = jobs.produces(j.type);
        if (!src) throw err(BAD_INPUT, 'not_a_piece_job');
        if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
        if (!TYPES[type].sources.includes(src)) throw err(BAD_INPUT, 'source_not_allowed');
        const code = product ?? j.payload?.product ?? null;
        let productId = null;
        if (code !== null) {
          if (typeof code !== 'string' || !CODE_RE.test(code)) throw err(BAD_INPUT, 'bad_product');
          productId = (await client.query('SELECT id FROM product WHERE lower(code) = lower($1)', [code])).rows[0]?.id;
          if (!productId) throw err(BAD_INPUT, 'unknown_product');
        }
        const n = (await client.query('SELECT count(*)::int AS n FROM piece WHERE job_id = $1', [jobId])).rows[0].n;
        if (n >= MAX_PER_JOB) throw err(BAD_INPUT, 'too_many_pieces');
        const ref = sourceRef ?? (typeof j.payload?.source === 'string' && REF_RE.test(j.payload.source) ? j.payload.source : null);
        let row;
        try {
          row = (await client.query('INSERT INTO piece (product_id, type, source, source_ref, from_ms, to_ms, drive_url, job_id, made_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *', [productId, type, src, ref, from, to, url, jobId, actor])).rows[0];
        } catch (e) {
          if (e.code === '23505') throw err(CONFLICT, 'duplicate_piece'); // نفس الملف أو نفس القص
          throw e;
        }
        await recordEvent(client, { actor, verb: 'piece.add', entity: 'piece', entityId: row.id, summary: `${type} ${src}${code ? ` ${code}` : ''}` });
        await client.query('COMMIT');
        return view({ ...row, product_code: code === null ? null : (await pool.query('SELECT code FROM product WHERE id = $1', [productId])).rows[0].code });
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    async list({ product, type, source, state, limit } = {}) {
      if (type !== undefined && type !== null && type !== '' && !has(TYPES, type)) throw err(BAD_INPUT, 'bad_piece_type');
      if (source !== undefined && source !== null && source !== '' && !has(SOURCES, source)) throw err(BAD_INPUT, 'bad_source');
      if (state !== undefined && state !== null && state !== '' && state !== 'ready' && state !== 'retired') throw err(BAD_INPUT, 'bad_state');
      if (product !== undefined && product !== null && product !== '' && product !== '_general' && !CODE_RE.test(String(product))) throw err(BAD_INPUT, 'bad_product');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : DEFAULT_LIST;
      const general = product === '_general';
      const rows = (
        await pool.query(`${SELECT} WHERE ($1::text IS NULL OR lower(pr.code) = lower($1)) AND (NOT $2 OR p.product_id IS NULL) AND ($3::text IS NULL OR p.type = $3) AND ($4::text IS NULL OR p.source = $4) AND ($5::text IS NULL OR p.state = $5) ORDER BY p.created_at DESC, p.id LIMIT $6`, [general || !product ? null : product, general, type || null, source || null, state || null, n]) // تقني: ترتيب المعاملات بالاستعلام
      ).rows;
      return rows.map(view);
    },

    /** عدد القطع الجاهزة لكل منتج (null = «عام») ونوع ومصدر. */
    async summary() {
      const rows = (await pool.query(`SELECT pr.code AS product, p.type, p.source, count(*)::int AS n FROM piece p LEFT JOIN product pr ON pr.id = p.product_id WHERE p.state = 'ready' GROUP BY pr.code, p.type, p.source ORDER BY pr.code NULLS FIRST, p.type, p.source LIMIT $1`, [MAX_PRODUCTS_SUMMARY * Object.keys(TYPES).length * 2])).rows;
      return rows;
    },

    async retire(id, actor) {
      if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
      const r = (await pool.query("UPDATE piece SET state = 'retired' WHERE id = $1 AND state = 'ready' RETURNING id", [id])).rows[0];
      if (!r) throw err(NOT_FOUND, 'not_found');
      await recordEvent(pool, { actor, verb: 'piece.retire', entity: 'piece', entityId: id, summary: '' });
      return { id, state: 'retired' };
    },
  };
}
