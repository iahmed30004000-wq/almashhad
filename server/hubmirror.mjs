// مرآة الميديا باير بقاعدة المشهد: بنسحب بنك الفيديو ونتائج التيست (hub-read.v1) لكل بلد بقائمة البلدان، وبنخزّنها زي ما إجت (upsert بـ(رقم، بلد)).
// قراءة بس: الحكم ما بنحسبه ولا بنبني عليه قرار. «ما في صف لهالبلد» = «ما انحكم بهالبلد»: ما بنخمّن ولا بننسخ من بلد تاني.
// الباب لسا ما فيه بلد على بنك الفيديو (حقل بالعقد غير موجود): حالة البنك وحدة للفيديو، مش لكل بلد (بيستنى باب v2).
const COUNTRY = /^[A-Z]{2}$/;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$/; // تقني: نفس نمط العقد (رقم/رمز بالأحرف الإنجليزية)
const NAME_MAX = 40; // تقني: طول اسم البلد (يطابق قيد الجدول)
const COUNTRIES_MAX = 12; // تقني: سقف قائمة البلدان (كل بلد = سحبة وباب، مش مئات)
const PAGE_LIMIT = 200; // تقني: أكبر صفحة بالعقد
const PRODUCTS_SHOWN = 200; // تقني: سقف قائمة المنتجات اللي بتنعرض بالفلتر
const KEEP_PULLS = 30; // تقني: كم صف سحبة منحتفظ فيه لكل باب (غيرها بنمسحه، مع آخر سحبة ناجحة)
const HOUR_MS = 3600000; // تقني: مللي ثانية بالساعة
const FORBIDDEN_NAME = new RegExp('[\\p{C}\\u2028\\u2029\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069\\u3164\\u2800]|[^\\P{Z} ]', 'u'); // تقني: ممنوع محارف التحكم والاتجاه والفراغات الشبيهة بالاسم (الفراغ العادي بس)
const STOP_CODES = new Set(['hub_throttled', 'hub_denied']); // تقني: أكواد بتوقف باقي الأبواب (ما بنضل نطرق على باب رافض)

const lastBy = (items, key) => [...new Map(items.map((i) => [key(i), i])).values()]; // تقني: نفس المفتاح بنفس الصفحة: الأخير بيغلب (وإلا القاعدة بترفض الـupsert)
const bad = (message = 'bad_request') => Object.assign(new Error(message), { status: 400 });
const iso = (d) => (d instanceof Date ? d.toISOString() : null);
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : null);

export function createHubMirror({ pool, hub, settings, now = () => new Date() }) {
  let pulling = null; // سحبة شغّالة: الطلب الثاني بينضم لها بدل ما نسحب مرتين

  async function countries() {
    return (await pool.query('SELECT code, name FROM hub_country ORDER BY position, code')).rows;
  }

  /** القائمة كاملة بتنحل محل القديمة (إضافة وحذف). بيانات الدولة المحذوفة بتضل بالقاعدة بس ما بتنعرض ولا بتنسحب. */
  async function setCountries(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > COUNTRIES_MAX) throw bad();
    const seen = new Set();
    const clean = list.map((c) => {
      const code = typeof c?.code === 'string' ? c.code.trim() : '';
      const name = typeof c?.name === 'string' ? c.name.trim() : '';
      if (!COUNTRY.test(code) || seen.has(code) || name.length < 1 || name.length > NAME_MAX || FORBIDDEN_NAME.test(name)) throw bad();
      seen.add(code);
      return { code, name };
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM hub_country WHERE code <> ALL($1::text[])', [clean.map((c) => c.code)]);
      for (const [i, c] of clean.entries()) {
        await client.query('INSERT INTO hub_country (code, name, position) VALUES ($1, $2, $3) ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, position = EXCLUDED.position', [c.code, c.name, i + 1]);
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    return countries();
  }

  async function record(kind, country, r) {
    await pool.query('INSERT INTO hub_pull (kind, country, at, ok, fetched, skipped, error, cursor) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [kind, country, now(), r.ok, r.fetched, r.skipped, r.error, r.cursor ?? null]);
    await pool.query(
      'DELETE FROM hub_pull WHERE kind = $1 AND country IS NOT DISTINCT FROM $2 AND id NOT IN (SELECT id FROM hub_pull WHERE kind = $1 AND country IS NOT DISTINCT FROM $2 ORDER BY id DESC LIMIT $3) AND id <> COALESCE((SELECT max(id) FROM hub_pull WHERE kind = $1 AND country IS NOT DISTINCT FROM $2 AND ok), 0)', // تقني: صفر = ما في ناجحة
      [kind, country, KEEP_PULLS],
    );
    const { cursor: _c, ...shown } = r;
    return { kind, country, ...shown };
  }

  async function upsertVideos(all, at) {
    const items = lastBy(all, (i) => i.number);
    if (!items.length) return;
    await pool.query(
      `INSERT INTO hub_video (number, job, product_code, status, created_at, updated_at, pulled_at)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::timestamptz[], $6::timestamptz[], $7::timestamptz[])
       ON CONFLICT (number) DO UPDATE SET job = EXCLUDED.job, product_code = EXCLUDED.product_code, status = EXCLUDED.status, created_at = EXCLUDED.created_at, updated_at = EXCLUDED.updated_at, pulled_at = EXCLUDED.pulled_at`,
      [items.map((i) => i.number), items.map((i) => i.job), items.map((i) => i.productCode), items.map((i) => i.status), items.map((i) => i.createdAt), items.map((i) => i.updatedAt), items.map(() => at)],
    );
  }

  async function upsertResults(all, country, at) {
    const items = lastBy(all, (i) => i.number);
    if (!items.length) return;
    await pool.query(
      `INSERT INTO hub_result (number, country, product_code, verdict, decided_on, basis, confirmed_orders, pulled_at)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::date[], $6::text[], $7::integer[], $8::timestamptz[])
       ON CONFLICT (number, country) DO UPDATE SET product_code = EXCLUDED.product_code, verdict = EXCLUDED.verdict, decided_on = EXCLUDED.decided_on, basis = EXCLUDED.basis, confirmed_orders = EXCLUDED.confirmed_orders, pulled_at = EXCLUDED.pulled_at`,
      [items.map((i) => i.number), items.map(() => country), items.map((i) => i.productCode), items.map((i) => i.verdict), items.map((i) => i.decidedOn), items.map((i) => i.basis), items.map((i) => i.confirmedOrders), items.map(() => at)],
    );
  }

  /** لو آخر سحبة لهالباب وقفت «ناقصة» عالسقف، بنكمّل من مؤشرها (وإلا بتضل بنفس الـ٢٥ صفحة الأولى للأبد). أي فشل بعدها بيرجّعنا للبداية. */
  async function resumeFrom(kind, country) {
    const r = (await pool.query('SELECT error, cursor FROM hub_pull WHERE kind = $1 AND country IS NOT DISTINCT FROM $2 ORDER BY id DESC LIMIT 1', [kind, country])).rows[0]; // تقني: آخر صف بس
    return r?.error === 'partial' && r.cursor && PLAIN.test(r.cursor) ? r.cursor : null;
  }

  /** سحبة باب واحد (لبلد واحد أو بلا بلد): صفحات بمؤشر لحد السقف، وكل صفحة بتنخزّن لحالها. الفشل بيتسجّل بكوده وما بيوقف باقي الأبواب. */
  async function pullDoor(kind, country, maxPages) {
    let cursor = await resumeFrom(kind, country);
    let fetched = 0;
    let skipped = 0;
    let pages = 0;
    try {
      for (;;) {
        const q = { limit: PAGE_LIMIT, ...(country ? { country } : {}), ...(cursor ? { cursor } : {}) };
        const body = await (kind === 'videos' ? hub.videos(q, { fresh: true }) : hub.testResults(q, { fresh: true }));
        if (!body.linked) return record(kind, country, { ok: false, fetched, skipped, error: 'not_linked' });
        if (!body.available) return record(kind, country, { ok: false, fetched, skipped, error: body.reason ?? 'not_ready' });
        const at = now();
        const items = kind === 'videos' ? body.items : body.items.filter((i) => i.country === country); // صف بلد غير المطلوب ما بنخزّنه تحت هالبلد
        await (kind === 'videos' ? upsertVideos(items, at) : upsertResults(items, country, at));
        fetched += items.length;
        skipped += body.skipped + (body.items.length - items.length);
        pages += 1;
        if (!body.nextCursor) return record(kind, country, { ok: true, fetched, skipped, error: null });
        if (pages >= maxPages) return record(kind, country, { ok: true, fetched, skipped, error: 'partial', cursor: body.nextCursor }); // فيه صفحات باقية: بنقول «ناقصة» وبنحفظ المؤشر
        cursor = body.nextCursor;
      }
    } catch (e) {
      const error = e.status ? e.message : 'db_error'; // خطأ قاعدة بياناتنا مش من الميديا باير: بنسجّله وباقي الأبواب بتكمّل
      return record(kind, country, { ok: false, fetched, skipped, error }).catch(() => ({ kind, country, ok: false, fetched, skipped, error }));
    }
  }

  async function pullAll() {
    const st = await hub.status();
    if (!st.linked) return { ...st, doors: [] };
    const maxPages = await settings.get('hub.pullMaxPages');
    const doors = [];
    let stopped = null; // أول رفض/تقييد من الميديا باير: ما بنكمّل نطرق على باقي الأبواب، بنسجّلها بنفس الكود
    for (const [kind, country] of [['videos', null], ...(await countries()).map((c) => ['results', c.code])]) {
      doors.push(stopped ? await record(kind, country, { ok: false, fetched: 0, skipped: 0, error: stopped }) : await pullDoor(kind, country, maxPages));
      if (!stopped && STOP_CODES.has(doors.at(-1).error)) stopped = doors.at(-1).error;
    }
    return { linked: true, doors };
  }

  function pull() {
    if (!pulling) {
      pulling = pullAll().finally(() => {
        pulling = null;
      });
    }
    return pulling;
  }

  /** بالمؤقّت: سحبة لو مرّ `hub.pullHours` من آخر سحبة (0 = بلا سحب تلقائي). ما في مفتاح = ساكت. */
  async function autoPull() {
    const hours = await settings.get('hub.pullHours');
    if (!hours) return null;
    const last = (await pool.query('SELECT max(at) AS at FROM hub_pull')).rows[0].at;
    if (last && now().getTime() - last.getTime() < hours * HOUR_MS) return null;
    return pull();
  }

  async function bank(q = {}) {
    const list = await countries();
    const codes = list.map((c) => c.code);
    if (q.country !== undefined && !codes.includes(q.country)) throw bad();
    if (q.product !== undefined && !PLAIN.test(String(q.product))) throw bad();
    if (q.cursor !== undefined && !PLAIN.test(String(q.cursor))) throw bad();
    const perPage = await settings.get('hub.cardsPerPage');
    const limit = q.limit === undefined ? perPage : Number(q.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_LIMIT) throw bad();
    const shown = q.country ? list.filter((c) => c.code === q.country) : list;
    const page = (
      await pool.query(
        [
          'WITH n AS (SELECT DISTINCT ON (number) number, product_code FROM (SELECT number, product_code, \'a\' AS src FROM hub_video UNION ALL SELECT number, product_code, \'b\' AS src FROM hub_result WHERE country IN (SELECT code FROM hub_country)) u ORDER BY number, src)', // بنك الفيديو أولاً لو اختلف المنتج، ونتائج بلد انحذف من القائمة ما بتظهر
          'SELECT number, product_code FROM n WHERE ($1::text IS NULL OR product_code = $1) AND ($2::text IS NULL OR number > $2)',
          'ORDER BY number LIMIT $3', // تقني: $3 باراميتر (حد الصفحة + واحد)، مش رقم مكتوب
        ].join(' '),
        [q.product ?? null, q.cursor ?? null, limit + 1],
      )
    ).rows;
    const more = page.length > limit;
    const rows = page.slice(0, limit);
    const numbers = rows.map((r) => r.number);
    const videos = new Map((await pool.query('SELECT number, status, created_at, updated_at, pulled_at FROM hub_video WHERE number = ANY($1::text[])', [numbers])).rows.map((r) => [r.number, r]));
    const results = new Map((await pool.query('SELECT number, country, verdict, decided_on, basis, confirmed_orders, pulled_at FROM hub_result WHERE number = ANY($1::text[]) AND country = ANY($2::text[])', [numbers, shown.map((c) => c.code)])).rows.map((r) => [`${r.number}|${r.country}`, r]));
    const items = rows.map((r) => {
      const v = videos.get(r.number);
      return {
        number: r.number,
        productCode: r.product_code,
        bankStatus: v?.status ?? null, // حالة البنك وحدة للفيديو (مش لكل بلد): الباب ما فيه بلد على بنك الفيديو
        createdAt: iso(v?.created_at),
        updatedAt: iso(v?.updated_at),
        countries: shown.map((c) => {
          const x = results.get(`${r.number}|${c.code}`);
          return x
            ? { country: c.code, name: c.name, judged: true, verdict: x.verdict, confirmedOrders: x.confirmed_orders, decidedOn: day(x.decided_on), basis: x.basis, pulledAt: iso(x.pulled_at) }
            : { country: c.code, name: c.name, judged: false }; // ما في صف = ما انحكم بهالبلد
        }),
      };
    });
    const products = (await pool.query(`SELECT DISTINCT product_code FROM (SELECT product_code FROM hub_video UNION SELECT product_code FROM hub_result WHERE country IN (SELECT code FROM hub_country)) u ORDER BY product_code LIMIT ${PRODUCTS_SHOWN}`)).rows.map((r) => r.product_code);
    const last = (await pool.query('SELECT DISTINCT ON (kind, country) kind, country, at, ok, fetched, skipped, error FROM hub_pull ORDER BY kind, country, id DESC')).rows;
    const lastOk = new Map((await pool.query('SELECT kind, country, max(at) AS at FROM hub_pull WHERE ok GROUP BY kind, country')).rows.map((r) => [`${r.kind}|${r.country ?? ''}`, r.at]));
    const door = (kind, country) => {
      const r = last.find((x) => x.kind === kind && (x.country ?? null) === country);
      return { kind, country, tried: Boolean(r), at: iso(r?.at), ok: r ? r.ok : null, error: r?.error ?? null, fetched: r ? r.fetched : null, lastOkAt: iso(lastOk.get(`${kind}|${country ?? ''}`)) };
    };
    const st = await hub.status();
    return {
      linked: st.linked,
      ...(st.reason ? { reason: st.reason } : {}),
      source: 'media_buyer',
      displayOnly: true,
      countries: list,
      products,
      pulls: [door('videos', null), ...list.map((c) => door('results', c.code))],
      items,
      nextCursor: more ? rows[rows.length - 1].number : null,
    };
  }

  /** عند الإغلاق: ننتظر السحبة الشغّالة (إن وجدت) بدون ما نبدأ وحدة جديدة. */
  const drain = () => (pulling ? pulling.catch(() => {}) : Promise.resolve());

  return { countries, setCountries, pull, autoPull, bank, drain };
}
