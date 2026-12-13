// باب «جاهز» — mashhad-ready.v1: شو خلّصو كل منفّذ (ميوز · هيرمز · كلود) من قطع وسيناريوهات وفيديوهات نهائية، للميديا باير.
// قراءة بس. العقد: docs/MASHHAD_READY.md. كل عنصر number وkind وproductCode بس (حقل جديد = نسخة جديدة). ولا بيانات زباين: رقم ونوع ورمز منتج.
export const SCHEMA = 'mashhad-ready.v1';
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/; // تقني: نمط العقد للرقم ورمز المنتج (حرف أو رقم أول، لحد 60)
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const ZONE = 'Asia/Amman'; // تقني: يوم since بتوقيت عمّان (مثل باقي أبواب الميديا باير)
const MAX_CURSOR = 300; // تقني: طول المؤشر الأقصى
const ORD_SCENARIO = 3; // تقني: رقم نوع السيناريو بتيار الصفوف
const MAX_ORD = 9; // تقني: أكبر رقم نوع بتيار الصفوف (1 قطعة · 2 فيديو · 3 سيناريو)
const MAX_KEY = 100; // تقني: أطول معرّف بالمؤشر (uuid أو مرجع شغلة)
const KEY_SHAPE = /^[A-Za-z0-9._-]+$/; // تقني: شكل المعرّف بالمؤشر (uuid أو مرجع شغلة)
const WINDOW_MS = 60_000; // تقني: نافذة حد النداءات (دقيقة)
const MAX_TRACKED = 200; // تقني: أكبر عدد مفاتيح بذاكرة الحد قبل ما ننظّفها

const bad = (message = 'bad_request') => Object.assign(new Error(message), { status: 400 });
const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** since: يوم (YYYY-MM-DD ← بداية اليوم بعمّان) أو لحظة كاملة بمنطقة. بيرجّع ISO UTC أو بيرمي 400. */
export function parseSince(value) {
  const v = String(value ?? '');
  if (DATE_ONLY.test(v)) {
    const probe = new Date(`${v}T00:00:00Z`);
    if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== v) throw bad();
    const part = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'longOffset' }).formatToParts(probe).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    const m = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(part);
    const MIN_PER_HOUR = 60; // تقني: تحويل إزاحة المنطقة
    const MS_PER_MIN = 60_000; // تقني: مللي ثانية بالدقيقة
    const off = m?.[1] ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * MIN_PER_HOUR + Number(m[3])) * MS_PER_MIN : 0; // تقني: خانة أرقام المنطقة
    return new Date(probe.getTime() - off).toISOString();
  }
  if (!INSTANT.test(v)) throw bad();
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw bad();
  return d.toISOString();
}

/** المؤشر مبهم (base64url) ومربوط بنفس المنفّذ وsince: مؤشر من فلتر تاني مرفوض. */
const encodeCursor = (c) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor(raw, doer, since) {
  if (raw.length > MAX_CURSOR || !/^[A-Za-z0-9_-]+$/.test(raw)) throw bad();
  let c;
  try {
    c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw bad();
  }
  const ok = c && typeof c === 'object' && c.d === doer && c.s === since && typeof c.t === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(c.t) && Number.isFinite(Date.parse(c.t)) && Date.parse(c.t) >= Date.parse(since) && Number.isInteger(c.o) && c.o >= 0 && c.o <= MAX_ORD && typeof c.k === 'string' && c.k.length <= MAX_KEY && KEY_SHAPE.test(c.k);
  if (!ok) throw bad();
  return c;
}

export function createReady({ pool, types, pieceTypes, settings, now = Date.now }) {
  const doers = types.doers ?? {};
  const kindOfType = new Map();
  for (const [kind, list] of Object.entries(types.kinds ?? {})) for (const t of list) if (pieceTypes.types[t]) kindOfType.set(t, kind);
  const pieceTypeList = [...kindOfType.keys()];
  const video = pieceTypes.video;
  const pageSize = types.pageSize;
  const videoStates = types.videoStates;
  const calls = new Map(); // اسم المفتاح ← أوقات نداءاته الأخيرة (ذاكرة، بتنمسح مع الإقلاع)

  return {
    SCHEMA,
    /** حد النداءات بالدقيقة لكل مفتاح (إعداد ready.callsPerMinute): بيرمي 429 لما يتعدّى. */
    async throttle(who) {
      const limit = Number(await settings.get('ready.callsPerMinute'));
      const t = now();
      const recent = (calls.get(who) ?? []).filter((x) => t - x < WINDOW_MS);
      if (recent.length >= limit) {
        calls.set(who, recent);
        throw Object.assign(new Error('throttled'), { status: 429 });
      }
      recent.push(t);
      calls.set(who, recent);
      if (calls.size > MAX_TRACKED) for (const [k, v] of calls) if (!v.some((x) => t - x < WINDOW_MS)) calls.delete(k);
    },
    doers: () => Object.keys(doers),
    /** doer، since: نص (ضروري)، cursor: نص اختياري. بيرجّع { schema, items, nextCursor } أو بيرمي 400. */
    async read({ doer, since, cursor }) {
      if (!Object.hasOwn(doers, String(doer))) throw bad();
      if (since == null || since === '') throw bad();
      const sinceIso = parseSince(since);
      const c = cursor ? decodeCursor(cursor, doer, sinceIso) : null;
      const patterns = doers[doer].tokens.map((n) => `token:${likeEscape(n)}#%`);
      if (!patterns.length) return { schema: SCHEMA, items: [], nextCursor: null };
      const after = c ? { t: c.t, o: c.o, k: c.k } : { t: sinceIso, o: -1, k: '' };
      // القطع (ord 1) والفيديوهات النهائية (ord 2) والسيناريوهات (ord 3) بتيار واحد مرتّب بالوقت ثم النوع ثم المعرّف: مؤشر واحد بيمشي عليهم
      const sql = `
        WITH src AS (
          SELECT p.created_at AS t, 1 AS o, p.id::text AS k, 'P' || p.seq::text AS number, p.type AS ptype, pr.code AS product
          FROM piece p JOIN product pr ON pr.id = p.product_id
          WHERE p.state = 'ready' AND p.clean IS NOT FALSE AND p.type = ANY($1::text[]) AND p.made_by LIKE ANY($2::text[])
          UNION ALL
          SELECT j.finished_at, 2, c.id::text, pr.code || '_' || $3::text || CASE WHEN length(c.rank::text) >= $4::int THEN c.rank::text ELSE lpad(c.rank::text, $4::int, '0') END, NULL, pr.code
          FROM combo c JOIN product pr ON pr.id = c.product_id JOIN job j ON j.id = c.job_id
          WHERE c.state = ANY($5::text[]) AND j.status = 'done' AND j.taken_by LIKE ANY($2::text[])
          UNION ALL
          SELECT j.finished_at, 3, j.id::text, j.ref, NULL, pr.code
          FROM job j JOIN scenario_text st ON st.job_id = j.id JOIN product pr ON pr.id = st.product_id
          WHERE j.type = 'scenario' AND j.status = 'done' AND j.ref IS NOT NULL AND j.taken_by LIKE ANY($2::text[])
        )
        SELECT to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ts, o, k, number, ptype, product
        FROM src
        WHERE (t, o, k) > ($6::timestamptz, $7::int, $8::text)
        ORDER BY t, o, k
        LIMIT $9::int`; // تقني: $9 معامل SQL
      const rows = (await pool.query(sql, [pieceTypeList, patterns, video.prefix, video.digits, videoStates, after.t, after.o, after.k, pageSize + 1])).rows;
      const more = rows.length > pageSize;
      const page = more ? rows.slice(0, pageSize) : rows;
      const items = [];
      for (const r of page) {
        const kind = r.o === 1 ? kindOfType.get(r.ptype) : r.o === 2 ? 'video' : 'scenario';
        const scenarioOk = r.o !== ORD_SCENARIO || r.number.toLowerCase().startsWith(r.product.toLowerCase()); // مرجع السيناريو نص حر: ما بنطلعه إلا لو بيبدأ برمز المنتج (ما بنطلع اسم ولا معرّف ملف)
        if (kind && scenarioOk && PLAIN.test(r.number) && PLAIN.test(r.product)) items.push({ number: r.number, kind, productCode: r.product }); // العنصر المخالف بيتشال (مش بيفشّل الصفحة)
      }
      const last = page.at(-1);
      return { schema: SCHEMA, items, nextCursor: more && last ? encodeCursor({ d: doer, s: sinceIso, t: last.ts, o: last.o, k: last.k }) : null };
    },
  };
}
