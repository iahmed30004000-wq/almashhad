// بوابات الجودة (خطوة 4): فحص قبل ما تنقبل الشغلة. السيناريو ما بينقبل لو بيشبه سيناريو قبله بنفس المنتج،
// والمونتاج ما بينقبل لو مش على قالب إعلانات أحمد الرابحة، ولقطة فلو الراسبة بتتسحب وبتنطلب بدالها (بحد أعلى).
// كل رقم إعداد (scenario.* / template.* / bank.clipRedoMax). الفحص بيتسجّل بـjob_check، و«finish_work» بيرفض لو ما في فحص ناجح.
import { looksPhone } from './jobs.mjs';
import { recordEvent } from './events.mjs';

const BAD_INPUT = 422; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const NOT_FOUND = 404; // تقني: رمز HTTP
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_MAX = 6000; // تقني: أقصى طول نص السيناريو
const BODY_MIN = 20; // تقني: أقصر سيناريو بيستاهل الفحص (أحرف)
const COMPARE_LAST = 300; // تقني: كم سيناريو سابق بنقارن معه
const SHINGLE = 3; // تقني: طول مقطع الكلمات بمقارنة التشابه
const MAX_CUTS = 60; // تقني: أقصى عدد قطعات بفحص المونتاج
const PCT = 100; // وحدة: نسبة مئوية
const REASON_MAX = 300; // تقني: طول سبب الرفض
const GATE_KIND = { scenario: 'scenario', clip_check: 'clip', montage: 'montage' }; // نوع الشغلة ← نوع الفحص (من jobtypes.gate)

const err = (status, error) => Object.assign(new Error(error), { status });

/** تطبيع عربي خفيف: بلا تشكيل ولا تطويل، ألف وياء وهاء موحّدة، حروف صغيرة، بلا ترقيم. */
const norm = (t) =>
  String(t ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const shingles = (text) => {
  const w = norm(text).split(' ').filter(Boolean);
  const out = new Set();
  if (w.length < SHINGLE) {
    if (w.length) out.add(w.join(' '));
    return out;
  }
  for (let i = 0; i + SHINGLE <= w.length; i += 1) out.add(w.slice(i, i + SHINGLE).join(' '));
  return out;
};

/** تشابه بالمية (جاكارد على مقاطع 3 كلمات). */
export function similarity(a, b) {
  const A = a instanceof Set ? a : shingles(a);
  const B = b instanceof Set ? b : shingles(b);
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const x of A) if (B.has(x)) both += 1;
  return Math.round((both * PCT) / (A.size + B.size - both));
}

/** قالب المونتاج: بيرجّع كودات الأسباب (فاضي = مطابق). نقية، للاختبار. */
export function templateReasons({ cuts, arabicText, keywords, endCard, instruments }, t) {
  const bad = [];
  if (cuts.length < t.minCuts || cuts.length > t.maxCuts) bad.push('cuts_count');
  if (cuts.some((ms) => ms < t.minCutMs || ms > t.maxCutMs)) bad.push('cut_length');
  if (arabicText !== true) bad.push('arabic_text');
  if (keywords !== t.keywords) bad.push('keyword');
  if (endCard !== true) bad.push('end_card');
  if (instruments !== false) bad.push('instruments');
  return bad;
}

export function createGates({ pool, settings, jobs }) {
  async function owned(c, jobId, actor, kind) {
    if (typeof jobId !== 'string' || !UUID.test(jobId)) throw err(NOT_FOUND, 'not_found');
    const j = (await c.query('SELECT type, status, taken_by, payload FROM job WHERE id = $1 FOR UPDATE', [jobId])).rows[0];
    if (!j) throw err(NOT_FOUND, 'not_found');
    if (GATE_KIND[j.type] !== kind || !jobs.gate(j.type)) throw err(BAD_INPUT, `not_a_${kind}_job`);
    if (j.status !== 'running' || j.taken_by !== actor) throw err(CONFLICT, 'not_yours');
    return j;
  }
  async function tx(fn) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  const saveCheck = (c, jobId, kind, ok, detail) =>
    c.query('INSERT INTO job_check (job_id, kind, ok, detail) VALUES ($1, $2, $3, $4) ON CONFLICT (job_id) DO UPDATE SET kind = EXCLUDED.kind, ok = EXCLUDED.ok, detail = EXCLUDED.detail, at = now()', [jobId, kind, ok, detail]);

  return {
    /** معلّق على jobs.finish: الشغلات اللي إلها بوابة لازم يكون فحصها ناجح. بعد الإنهاء: المونتاج بيصير «بيستنى مشاهدة». */
    hook: {
      async before(c, { id, type }) {
        const kind = GATE_KIND[type];
        if (!kind || !jobs.gate(type)) return;
        const ok = (await c.query('SELECT ok FROM job_check WHERE job_id = $1 AND kind = $2', [id, kind])).rows[0]?.ok;
        if (ok !== true) throw err(CONFLICT, `${kind}_unchecked`);
      },
      async after(c, { id, type }) {
        if (GATE_KIND[type] === 'montage' && jobs.gate(type)) await c.query("UPDATE combo SET state = 'review' WHERE job_id = $1 AND state = 'queued'", [id]);
      },
    },

    /** السيناريو: لازم يختلف عن سيناريوهات المنتج المقبولة قبله (نسبة التشابه تحت scenario.maxSimilarityPct). */
    checkScenario: ({ jobId, text }, actor) =>
      tx(async (c) => {
        const j = await owned(c, jobId, actor, 'scenario');
        if (typeof text !== 'string') throw err(BAD_INPUT, 'bad_text');
        const body = text.normalize('NFKC').trim();
        if (body.length < BODY_MIN || body.length > BODY_MAX) throw err(BAD_INPUT, 'bad_text');
        if (looksPhone(body)) throw err(BAD_INPUT, 'customer_data');
        const max = await settings.get('scenario.maxSimilarityPct');
        const code = j.payload?.product ?? null;
        const pid = code ? (await c.query('SELECT id FROM product WHERE lower(code) = lower($1)', [String(code)])).rows[0]?.id ?? null : null;
        const mine = shingles(body);
        let top = { pct: 0, ref: null };
        const prev = (await c.query('SELECT st.body, j.ref FROM scenario_text st JOIN job j ON j.id = st.job_id WHERE st.job_id <> $1 AND st.product_id IS NOT DISTINCT FROM $2 ORDER BY st.created_at DESC LIMIT $3', [jobId, pid, COMPARE_LAST])).rows;
        for (const r of prev) {
          const pct = similarity(mine, shingles(r.body));
          if (pct > top.pct) top = { pct, ref: r.ref };
        }
        const ok = top.pct <= max; // «أعلى تشابه مسموح»: المساواة مسموحة
        await saveCheck(c, jobId, 'scenario', ok, { similarityPct: top.pct, max });
        if (ok) await c.query('INSERT INTO scenario_text (job_id, product_id, body) VALUES ($1, $2, $3) ON CONFLICT (job_id) DO UPDATE SET body = EXCLUDED.body, product_id = EXCLUDED.product_id, created_at = now()', [jobId, pid, body]);
        else await c.query('DELETE FROM scenario_text WHERE job_id = $1', [jobId]);
        await recordEvent(c, { actor, verb: 'gate.scenario', entity: 'job', entityId: jobId, summary: `${ok ? 'ok' : 'similar'} ${top.pct}%` });
        return ok ? { ok: true, similarityPct: top.pct } : { ok: false, reason: 'too_similar', similarityPct: top.pct, maxPct: max, similarTo: top.ref };
      }),

    /** المونتاج: قطعات 9-12 كل وحدة 2-3 ثواني، نص عربي بكلمة ملوّنة وحدة، شاشة نهاية، أصوات بشرية بدل الآلات (كلها إعدادات template.*). */
    checkMontage: ({ jobId, cutsMs, arabicText, keywords, endCard, instruments }, actor) =>
      tx(async (c) => {
        await owned(c, jobId, actor, 'montage');
        if (!Array.isArray(cutsMs) || cutsMs.length === 0 || cutsMs.length > MAX_CUTS || !cutsMs.every((x) => Number.isInteger(x) && x > 0)) throw err(BAD_INPUT, 'bad_cuts');
        if (typeof arabicText !== 'boolean' || typeof endCard !== 'boolean' || typeof instruments !== 'boolean' || !Number.isInteger(keywords) || keywords < 0) throw err(BAD_INPUT, 'bad_check');
        const [minCuts, maxCuts, minCutMs, maxCutMs, kw] = await Promise.all(['template.minCuts', 'template.maxCuts', 'template.minCutMs', 'template.maxCutMs', 'template.keywords'].map((k) => settings.get(k)));
        const bad = templateReasons({ cuts: cutsMs, arabicText, keywords, endCard, instruments }, { minCuts, maxCuts, minCutMs, maxCutMs, keywords: kw });
        await saveCheck(c, jobId, 'montage', bad.length === 0, { cuts: cutsMs.length, bad });
        await recordEvent(c, { actor, verb: 'gate.montage', entity: 'job', entityId: jobId, summary: bad.length ? bad.join(',') : 'ok' });
        return bad.length ? { ok: false, reasons: bad } : { ok: true };
      }),

    /** فحص لقطة فلو: pass بيسمح بإنهاء الشغلة؛ fail بيسحب اللقطة وبيطلب بدالها (حد أعلى bank.clipRedoMax، بعده «بدّه إيد»). */
    checkClip: ({ jobId, pieceId, verdict, reason }, actor) =>
      tx(async (c) => {
        await owned(c, jobId, actor, 'clip');
        if (verdict !== 'pass' && verdict !== 'fail') throw err(BAD_INPUT, 'bad_verdict');
        if (typeof pieceId !== 'string' || !UUID.test(pieceId)) throw err(NOT_FOUND, 'not_found');
        const pc = (await c.query("SELECT p.id, p.type, p.source, p.state, pr.code, COALESCE((SELECT (j.payload->>'redo')::int FROM job j WHERE j.id = p.job_id), 0) AS redo FROM piece p LEFT JOIN product pr ON pr.id = p.product_id WHERE p.id = $1 FOR UPDATE OF p", [pieceId])).rows[0];
        if (!pc || pc.state !== 'ready') throw err(NOT_FOUND, 'not_found');
        if (pc.source !== 'ai') throw err(BAD_INPUT, 'not_an_ai_piece');
        if (verdict === 'pass') {
          await saveCheck(c, jobId, 'clip', true, { verdict });
          await recordEvent(c, { actor, verb: 'gate.clip', entity: 'piece', entityId: pieceId, summary: 'pass' });
          return { ok: true };
        }
        const why = typeof reason === 'string' ? reason.trim().slice(0, REASON_MAX) : '';
        if (!why || looksPhone(why)) throw err(BAD_INPUT, why ? 'customer_data' : 'reason_required');
        const max = await settings.get('bank.clipRedoMax');
        await c.query("UPDATE piece SET state = 'retired' WHERE id = $1", [pieceId]);
        await c.query("UPDATE combo SET state = 'canceled' WHERE state = 'planned' AND id IN (SELECT combo_id FROM combo_piece WHERE piece_id = $1)", [pieceId]); // خطط مخطّطة فيها اللقطة بتنلغى
        if (pc.redo + 1 > max) {
          await saveCheck(c, jobId, 'clip', true, { verdict, redo: 'limit' });
          await recordEvent(c, { actor, verb: 'gate.clip', entity: 'piece', entityId: pieceId, summary: 'fail redo_limit' });
          return { ok: false, retired: true, requeued: false, reason: 'redo_limit' }; // الشغلة بتنهي بنتيجة «راسبة»؛ الناقص بيظهر باللوحة وأحمد بيقرّر
        }
        await jobs.put({ type: 'flow_clip', ref: `redo-${pc.code ?? 'general'}-${pc.type}`.slice(0, 100), payload: { ...(pc.code ? { product: pc.code } : {}), piece_type: pc.type, count: 1, redo: pc.redo + 1 } }, actor, c); // تقني: طول المرجع الأقصى
        await saveCheck(c, jobId, 'clip', true, { verdict, redo: pc.redo + 1 });
        await recordEvent(c, { actor, verb: 'gate.clip', entity: 'piece', entityId: pieceId, summary: `fail requeued ${pc.redo + 1}` });
        return { ok: false, retired: true, requeued: true, redo: pc.redo + 1 };
      }),
  };
}
