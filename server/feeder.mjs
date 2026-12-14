// الماكينة بتغذّي حالها: بدل ما حدا يحط الشغل بإيده، بتمشي على اللوحة كل كم دقيقة وبتحط الخطوة الجاية، وكل خطوة مرة وحدة بس.
//   1) السلسلة (feed.chain): رابط انقبل ← تنزيل · التنزيل خلص ← قص · القص طلّع قطع ← تصنيف وتسمية.
//   2) الناقص (feed.gap): منتج تحت الهدف بالبنك ← شغلات سيناريو وموسيقى (الأعداد والمدد إعدادات).
//   3) الإنذار (feed.alarm): منتج ناقص وما إله ولا شغلة على اللوحة من feed.alarmMinutes ← سطر واحد لأحمد (مرة بكل حلقة، بيتصفّر لما تظهر شغلة).
// كل المفاتيح مطفية بالبداية. ما بنخترع كود منتج ولا بنحكي مع الميديا باير؛ الرابط بيمرّ بقفله الأصلي (مكرر/صفحاتي/مصدر ممنوع) قبل ما يوصل هون.
import { randomBytes } from 'node:crypto';
import { looksPhone } from './jobs.mjs';

const ACTOR = 'token:feeder'; // تقني: اسم الفاعل اللي بيظهر باللوحة (بادئة token: بتخلّيه ظاهر مش «owner»)
const LOCK_KEY = 7370003; // تقني: رقم قفل الماكينة (حلقة وحدة بالمرة حتى لو في أكتر من نسخة)
const MAX_VALUE = 300; // تقني: أقصى طول قيمة بمحتوى الشغلة (نفس حد اللوحة)
const MS_PER_MINUTE = 60000; // تقني: ميلي ثانية بالدقيقة
const HOUR_MS = 3600000; // تقني: ميلي ثانية بالساعة
const DAY_MS = 86400000; // تقني: ميلي ثانية باليوم
const ALARM_LISTED = 5; // تقني: أقصى منتجات بسطر الإنذار الواحد
const OPEN = "('queued', 'running', 'needs_hand')"; // تقني: حالات الشغلة المفتوحة
const SAFE_ID = "translate(replace({}::text, '-', ''), '0123456789', 'ghijklmnop')"; // تقني: معرّف الشغلة بحروف بس (الأرقام المتتالية أو بينها شرطة بتشبه تلفون وبترفضها اللوحة)
const LETTERS = 'abcdefghijklmnop'; // تقني: 16 حرف = نصف بايت (ما في أرقام بمرجع الشغلة)
const ID_BYTES = 4; // تقني: بايتات اللاحقة العشوائية بمرجع السيناريو/الموسيقى

export function createFeeder({ pool, settings, jobs, bank, notify = null, reasons = {}, now = () => new Date() }) {
  let last = null; // نتيجة آخر حلقة (للعرض)
  let lastAt = 0;
  let running = null;

  const get = (k) => settings.get(k);

  /** يحط شغلة؛ 'full' لو اللوحة ممتلئة، null لو انرفضت (بنعدّها متخطّاة)، وإلا الشغلة. */
  async function put(type, ref, payload) {
    try {
      return await jobs.put({ type, ref, payload }, ACTOR);
    } catch (e) {
      if (e.status === 409) return 'full'; // تقني: too_many
      if (e.status === 422) return null; // تقني: محتوى ما قبلته اللوحة
      throw e;
    }
  }

  async function chain(budget, out) {
    const back = await get('feed.chainBackDays');
    if (!back) return 0;
    const since = new Date(now().getTime() - back * DAY_MS);
    let made = 0;
    const step = async (rows, make, key) => {
      const seen = new Set(); // نفس المفتاح بنفس الدفعة (قصّين لنفس الرابط، تصنيفين لنفس المنتج): مرة وحدة
      for (const r of rows) {
        if (made >= budget) return;
        const [type, ref, payload] = make(r);
        const k = key(r);
        if (seen.has(k)) continue;
        seen.add(k);
        const j = await put(type, ref, payload);
        if (j === 'full') {
          out.full = true;
          made = budget;
          return;
        }
        if (j) {
          made += 1;
          out[type] = (out[type] ?? 0) + 1;
        } else {
          out.skipped += 1;
          (out.refused ??= []).push(ref); // اللوحة رفضتها (محتوى): بتنعرض بنتيجة الحلقة
        }
      }
    };
    const q = async (sql, limit = budget) => (await pool.query(sql, [since, limit])).rows;
    // 1) رابط انقبل (قفله مرق) وما إله شغلة تنزيل؛ بحدّ التنزيلات المفتوحة (مفتاح ميوز مسرّب ما بيفيض اللوحة)
    const openDl = (await pool.query(`SELECT count(*)::int AS n FROM job WHERE type = 'download' AND status IN ${OPEN}`)).rows[0].n; // تقني: عدّ مفتوحة
    const room = Math.max(0, Math.min(budget, (await get('feed.downloadsMax')) - openDl));
    if (room > 0) await step(
      await q(
        [
          'SELECT l.seq, l.canonical_url AS url, p.code FROM link l LEFT JOIN product p ON p.id = l.found_for_product',
          "WHERE l.created_at >= $1 AND NOT EXISTS (SELECT 1 FROM job j WHERE j.type = 'download' AND j.payload->>'source' = 'L' || l.seq::text)",
          'ORDER BY l.seq LIMIT $2', // تقني: $2 باراميتر (الميزانية)
        ].join(' '),
        room,
      ),
      (r) => {
        const source = `L${r.seq}`;
        const withUrl = r.url.length <= MAX_VALUE && !looksPhone(r.url); // رابط فيه رقم طويل (معرّف تيكتوك) ما بيمرّ من فحص اللوحة: بدونه، والمنفّذ بيجيبه بكود الرابط
        return ['download', source, { source, ...(r.code ? { product: r.code } : {}), ...(withUrl ? { url: r.url } : {}) }];
      },
      (r) => r.seq,
    );
    // 2) التنزيل خلص وللرابط منتج ← قص (بدون منتج ما بنخمّن: القطعة لازم إلها منتج)
    if (made < budget) {
      await step(
        await q(
          [
            'SELECT ' + SAFE_ID.replace('{}', 'd.id') + ' AS fid, d.payload->>\'source\' AS source, p.code, d.drive_url FROM job d JOIN link l ON \'L\' || l.seq::text = d.payload->>\'source\' JOIN product p ON p.id = l.found_for_product',
            "WHERE d.type = 'download' AND d.status = 'done' AND d.put_at >= $1 AND NOT EXISTS (SELECT 1 FROM job c WHERE c.type = 'cut' AND c.payload->>'source' = d.payload->>'source')",
            'ORDER BY d.finished_at LIMIT $2', // تقني: $2 باراميتر (الميزانية)
          ].join(' '),
        ),
        (r) => ['cut', r.source, { source: r.source, product: r.code, from_job: r.fid, ...(r.drive_url && r.drive_url.length <= MAX_VALUE && !looksPhone(r.drive_url) ? { drive: r.drive_url } : {}) }],
        (r) => r.source,
      );
    }
    // 3) القص طلّع قطع ← تصنيف وتسمية لمنتجه (وما في تصنيف مفتوح لنفس المنتج)
    if (made < budget) {
      await step(
        await q(
          [
            `SELECT c.id, ${SAFE_ID.replace('{}', 'c.id')} AS fid, c.payload->>'source' AS source, c.payload->>'product' AS product FROM job c`,
            "WHERE c.type = 'cut' AND c.status = 'done' AND c.put_at >= $1 AND c.payload ? 'product' AND EXISTS (SELECT 1 FROM piece pc WHERE pc.job_id = c.id)",
            "AND NOT EXISTS (SELECT 1 FROM job k WHERE k.type = 'classify_name' AND (k.payload->>'from_job' = " + SAFE_ID.replace('{}', 'c.id') + " OR (k.status IN ('queued', 'running', 'needs_hand') AND k.payload->>'product' = c.payload->>'product')))",
            'ORDER BY c.finished_at LIMIT $2', // تقني: $2 باراميتر (الميزانية)
          ].join(' '),
        ),
        (r) => ['classify_name', r.source, { product: r.product, from_job: r.fid, ...(r.source ? { source: r.source } : {}) }],
        (r) => r.product,
      );
    }
    return made;
  }

  const suffix = () => Array.from(randomBytes(ID_BYTES), (b) => LETTERS[b >> 4] + LETTERS[b & 15]).join(''); // تقني: نصف البايت العالي والواطي (4 بت) // أحرف بس: ما بيطلع رقم شبيه بتلفون بأي حظ

  async function gapProducts() {
    const active = new Set((await pool.query('SELECT code FROM product WHERE active')).rows.map((r) => r.code));
    const g = await bank.gap(undefined, { names: false, settings: false });
    return g.products.filter((p) => active.has(p.product) && p.totals.missingReal + p.totals.missingAi > 0).map((p) => p.product);
  }

  async function fill(products, budget, out) {
    const per = { scenario: await get('feed.scenarioPerRun'), music: await get('feed.musicPerRun') };
    const openMax = await get('feed.openMax');
    const gapMs = (await get('feed.gapHours')) * HOUR_MS;
    const tag = { scenario: 'SC', music: 'MU' };
    let made = 0;
    for (const code of products) {
      if (made >= budget) break;
      const stat = (await pool.query(`SELECT type, count(*) FILTER (WHERE status IN ${OPEN})::int AS open, max(put_at) FILTER (WHERE put_by = $2) AS auto FROM job WHERE type IN ('scenario', 'music') AND payload->>'product' = $1 GROUP BY type`, [code, ACTOR])).rows; // تقني: المنتج والفاعل باراميترات
      const by = new Map(stat.map((r) => [r.type, r]));
      for (const type of ['scenario', 'music']) {
        const s = by.get(type);
        if (s?.auto && now().getTime() - s.auto.getTime() < gapMs) continue; // دفعتنا الأخيرة لسا حديثة
        const n = Math.min(per[type], openMax - (s?.open ?? 0), budget - made);
        for (let i = 0; i < n; i += 1) {
          const j = await put(type, `${code}-${tag[type]}-${suffix()}`, { product: code });
          if (j === 'full') {
            out.full = true;
            return made;
          }
          if (j) {
            made += 1;
            out[type] = (out[type] ?? 0) + 1;
          } else out.skipped += 1;
        }
      }
    }
    return made;
  }

  async function alarm(products, out, gapOn) {
    const wait = (await get('feed.alarmMinutes')) * MS_PER_MINUTE;
    const gapMs = (await get('feed.gapHours')) * HOUR_MS;
    const t = now();
    const stuck = [];
    const empty = [];
    for (const code of products) {
      const open = (await pool.query(`SELECT 1 FROM job WHERE status IN ${OPEN} AND (payload->>'product' = $1 OR starts_with(ref, $1 || '-SC-') OR starts_with(ref, $1 || '-MU-')) LIMIT 1`, [code])).rowCount > 0; // تقني: واحدة تكفي
      if (open) continue;
      // الناقص شغّال وبدفعة حديثة من عندنا: السكوت المقصود بين الدفعات (feed.gapHours) مش لوحة فاضية
      if (gapOn && (await pool.query("SELECT 1 FROM job WHERE put_by = $2 AND type IN ('scenario', 'music') AND payload->>'product' = $1 AND put_at > $3 LIMIT 1", [code, ACTOR, new Date(t.getTime() - gapMs)])).rowCount > 0) continue; // تقني: واحدة تكفي
      empty.push(code);
      const st = (await pool.query('INSERT INTO feed_state (product, empty_since) VALUES ($1, $2) ON CONFLICT (product) DO UPDATE SET product = EXCLUDED.product RETURNING empty_since, alarmed_at', [code, t])).rows[0];
      if (!st.alarmed_at && t.getTime() - st.empty_since.getTime() >= wait) stuck.push(code);
    }
    // اللي ما عاد ناقص أو ظهرت إله شغلة: الحلقة خلصت، بيتصفّر وبيقدر ينذر من جديد
    await pool.query('DELETE FROM feed_state WHERE NOT (product = ANY($1::text[]))', [empty]);
    if (!stuck.length) return;
    const shown = stuck.slice(0, ALARM_LISTED).join('، ');
    const minutes = Math.round(wait / MS_PER_MINUTE);
    const more = stuck.length > ALARM_LISTED ? ` +${stuck.length - ALARM_LISTED}` : '';
    try {
      const head = String(reasons.feedAlarm ?? 'feed alarm').replace('{minutes}', String(minutes));
      const r = await notify?.send(`${head} ${shown}${more}`);
      if (r?.sent) {
        await pool.query('UPDATE feed_state SET alarmed_at = $2 WHERE product = ANY($1::text[])', [stuck, t]);
        out.alarmed = stuck;
      } else out.alarmPending = stuck; // تيليجرام مش مضبوط: ما بنعتبرها انبعتت
    } catch {
      out.alarmPending = stuck; // فشل الإرسال: بنحاول بالحلقة الجاية
    }
  }

  async function tick() {
    const [c, g, a] = await Promise.all([get('feed.chain'), get('feed.gap'), get('feed.alarm')]);
    if (!c && !g && !a) return { off: true };
    const client = await pool.connect();
    let locked = false;
    let drop = false;
    try {
      locked = (await client.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_KEY])).rows[0].ok;
      if (!locked) return { busy: true };
      const out = { at: now().toISOString(), skipped: 0 };
      let budget = await get('feed.maxPerTick');
      if (c) budget -= await chain(budget, out);
      let products = null;
      if (g || a) products = await gapProducts();
      if (g && budget > 0 && !out.full) await fill(products, budget, out);
      if (a) await alarm(products, out, Boolean(g));
      else await pool.query('DELETE FROM feed_state'); // الإنذار مطفي: ما بنخلّي حالة قديمة تنفجر لما ينفتح
      return out;
    } finally {
      if (locked) await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => { drop = true; }); // ما انفتح القفل: بنسكّر الاتصال نفسه (بيفكّه)
      client.release(drop || undefined);
    }
  }

  function run() {
    if (!running) {
      lastAt = now().getTime(); // حتى لو فشلت: ما بنعيد كل دقيقة، بنستنى feed.tickMinutes
      running = tick()
        .then((r) => {
          last = r;
          return r;
        })
        .finally(() => {
          running = null;
        });
    }
    return running;
  }

  return {
    run,
    /** بالمؤقّت: بتشتغل لو مرّ feed.tickMinutes من آخر حلقة، ولو في مفتاح تشغيل مفتوح. فشلها ما بيطيّر الخادم. */
    async auto() {
      if (running) return null;
      const every = (await get('feed.tickMinutes')) * MS_PER_MINUTE;
      if (lastAt && now().getTime() - lastAt < every) return null;
      return run();
    },
    async status() {
      const [chain_, gap, alarm_] = await Promise.all([get('feed.chain'), get('feed.gap'), get('feed.alarm')]);
      return { switches: { chain: chain_, gap, alarm: alarm_ }, last };
    },
    drain: () => (running ? running.catch(() => {}) : Promise.resolve()),
  };
}
