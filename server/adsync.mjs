// سحب نتائج الإعلانات اليومية من الميديا باير (باب القراءة الموجود: GET /api/vidpattern/ad-performance، توكن vp:read).
// قراءة بس، وكل رقم بيجي جاهز من الميديا باير (ما بنحسب شي هون). كل صف داخل = انخزن + تعدّل + ما تغيّر + انرفض.
// إعلان ما انربط بفيديو بيبقى بلا ربط وبينعرض بقائمته؛ ما بنخمّن.
import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import { recordEvent } from './events.mjs';

const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const err = (code, extra) => Object.assign(new Error(code), { code, ...extra });
const DOOR_PATH = '/api/vidpattern/ad-performance';
const DOOR_MAX_DAYS = 31; // تقني: أقصى نطاق بالطلب الواحد عند الباب (عقد الميديا باير)
const DAY_MS = 86_400_000; // وحدة: مللي ثانية باليوم
const CALL_TIMEOUT_MS = 20_000; // تقني: مهلة خمول السوكيت
const TOTAL_TIMEOUT_MS = 60_000; // تقني: مهلة كلية للنداء الواحد
const MAX_BYTES = 8 * 1024 * 1024; // تقني: أقصى حجم رد مقبول
const MAX_ROWS = 40_000; // تقني: أقصى صفوف بالنداء الواحد
const MAX_CHUNKS = 6; // تقني: أقصى عدد نداءات بالسحبة (6 × 31 يوم)
const KEEP_RUNS = 30; // تقني: كم سحبة بنحتفظ بسجلها
const STALE_RUN_MS = 60 * 60 * 1000; // تقني: سحبة عالقة أكتر من ساعة بتنحسب فاشلة (أكبر بوضوح من 6 نداءات × المهلة الكلية)
const LIST_MAX = 200; // تقني: أقصى صفوف بقوائم الشاشة
const LINK_BATCH = 100; // تقني: أسماء إعلانات بكل دفعة ربط (كل استعلام لازم يخلص بثواني قليلة)
const WRITE_CHUNK = 500; // تقني: حجم دفعة الكتابة
const NAME_MAX = 300; // تقني: أقصى طول اسم إعلان
const SPEND_MAX = 1e9; // تقني: سقف منطقي للصرف اليومي لإعلان (فوقه الصف مرفوض)
const COUNT_MAX = 1e7; // تقني: سقف منطقي للطلبات اليومية
const REFUSAL_CAP = 2000; // تقني: أقصى مرفوضات منخزّنة للسحبة
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);

// نطاقات ما بنتصل فيها: صفر، خاص، loopback، CGNAT، link-local، معزول، توثيق، multicast وما بعده، وأشكال IPv6 المقابلة.
// BlockList بيفهم الصيغ كلها (مضغوطة، mapped بالنقط أو بالهيكس) لأنه بيحلّل العنوان لبايتات، مش مقارنة نص.
const blocked = new net.BlockList();
for (const c of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']) {
  const [base, bits] = c.split('/');
  blocked.addSubnet(base, Number(bits), 'ipv4');
}
for (const c of ['::/128', '::1/128', '::/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001:db8::/32', '2002::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8']) {
  const [base, bits] = c.split('/');
  blocked.addSubnet(base, Number(bits), 'ipv6');
}

/** عنوان عام فقط: ما بنسمح بداخلي/خاص/loopback/link-local/CGNAT/معزول بأي صيغة. */
export function isPublicIp(ip) {
  if (net.isIPv4(ip)) return !blocked.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return !blocked.check(ip, 'ipv6');
  return false;
}

/** lookup بيستعمله الاتصال نفسه: الفحص وقت الاتصال (مش قبله) فما في مجال لتبديل الـDNS بين الفحص والاتصال. */
export function safeLookup(hostname, options, cb) {
  dnsLookup(hostname, { ...options, all: true, verbatim: true }, (e, addrs) => {
    if (e) return cb(e);
    const bad = addrs.find((a) => !isPublicIp(a.address));
    if (bad || !addrs.length) return cb(err('mediabuyer_private_address'));
    if (options?.all) return cb(null, addrs);
    return cb(null, addrs[0].address, addrs[0].family);
  });
}

/** النداء الفعلي: https بس، بلا تحويلات، بمهلة وحد حجم. الاختبارات بتحقن بديل عنه (get). */
export function httpsGet(url, headers) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !isPublicIp(host)) return reject(err('mediabuyer_private_address')); // العنوان الحرفي بيتخطى lookup
    const total = setTimeout(() => req.destroy(err('mediabuyer_unreachable')), TOTAL_TIMEOUT_MS); // مهلة كلية (مش خمول بس)
    const req = https.get(url, { headers, lookup: safeLookup, timeout: CALL_TIMEOUT_MS }, (res) => {
      if (Number(res.headers['content-length']) > MAX_BYTES) {
        req.destroy(err('mediabuyer_too_big'));
        return;
      }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > MAX_BYTES) {
          req.destroy(err('mediabuyer_too_big'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        clearTimeout(total);
        resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(err('mediabuyer_unreachable')));
    req.on('error', (e) => clearTimeout(total) || reject(e?.code?.startsWith?.('mediabuyer_') ? e : err(e?.code === 'mediabuyer_private_address' ? 'mediabuyer_private_address' : 'mediabuyer_unreachable')));
  });
}

/** نطاقات ≤31 يوم من from إلى to (شاملين). */
export function windows(from, to) {
  const out = [];
  for (let s = dayMs(from); s <= dayMs(to); s += DOOR_MAX_DAYS * DAY_MS) out.push([dayOf(s), dayOf(Math.min(s + (DOOR_MAX_DAYS - 1) * DAY_MS, dayMs(to)))]);
  return out;
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const int = (v) => (Number.isInteger(v) && v >= 0 && v <= COUNT_MAX ? v : null);

/** صف الباب → صف نظيف، أو { reason }. */
export function cleanRow(r, from, to) {
  if (!r || typeof r !== 'object') return { reason: 'bad_row' };
  const name = typeof r.ad_name === 'string' ? r.ad_name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > NAME_MAX) return { reason: 'bad_name' };
  if (typeof r.date !== 'string' || !DAY.test(r.date) || Number.isNaN(dayMs(r.date)) || dayOf(dayMs(r.date)) !== r.date) return { reason: 'bad_date' };
  if (r.date < from || r.date > to) return { reason: 'out_of_window' };
  const spend = num(r.spend);
  if (spend === null || spend < 0 || spend > SPEND_MAX) return { reason: 'bad_spend' };
  const orders = int(r.orders);
  const delivered = int(r.delivered);
  const collected = int(r.collected);
  if (orders === null || delivered === null || collected === null) return { reason: 'bad_count' };
  if (delivered > orders || collected > delivered) return { reason: 'inconsistent' };
  let engagement = null;
  if (r.engagement !== null && r.engagement !== undefined) {
    engagement = num(r.engagement);
    if (engagement === null || engagement < 0 || engagement > 1) return { reason: 'bad_engagement' };
  }
  const cents = Math.round(spend * 100) / 100; // تقني: منزلتين عشريتين (سنت)
  return { name, day: r.date, spend: cents, orders, delivered, collected, engagement };
}

const hashOf = (c) => createHash('sha256').update(JSON.stringify([c.spend, c.orders, c.delivered, c.collected, c.engagement])).digest('hex');

export function createAdSync({ pool, vault, settings, get = httpsGet, now = () => Date.now() }) {
  const inflight = new Set();

  async function door() {
    const base = await vault.get('mediabuyer.baseUrl');
    const token = await vault.get('mediabuyer.token');
    if (!base || !token) {
      const unreadable = (await vault.state?.('mediabuyer.baseUrl')) === 'unreadable' || (await vault.state?.('mediabuyer.token')) === 'unreadable';
      throw err(unreadable ? 'mediabuyer_key_unreadable' : 'mediabuyer_key_missing');
    }
    return { base, token };
  }

  async function pull({ base, token }, from, to) {
    const url = new URL(`${DOOR_PATH}?since=${from}&until=${to}`, base);
    if (url.protocol !== 'https:' || url.origin + '/' !== base) throw err('mediabuyer_key_missing'); // الأصل لازم يبقى نفس المخزّن
    let res;
    try {
      res = await get(url, { authorization: `Bearer ${token}`, accept: 'application/json' });
    } catch (e) {
      throw err(e?.code && String(e.code).startsWith('mediabuyer_') ? e.code : 'mediabuyer_unreachable');
    }
    if (res.status === 401 || res.status === 403) throw err('mediabuyer_denied', { status: res.status });
    if (res.status !== 200) throw err('mediabuyer_error', { status: res.status });
    let j;
    try {
      j = JSON.parse(res.text);
    } catch {
      throw err('mediabuyer_bad_answer');
    }
    if (!j || !Array.isArray(j.rows)) throw err('mediabuyer_bad_answer');
    if (j.rows.length > MAX_ROWS) throw err('too_many_rows');
    return j.rows;
  }

  /** ربط الصفوف اللي بلا فيديو، بدفعات من أسماء الإعلانات (مش صفوف): (1) اسم الإعلان بجدول video_ad بفيديو واحد بس، (2) الخانة الخامسة من الاسم = كود فيديو. */
  async function link(db) {
    let total = 0;
    let after = '';
    for (;;) {
      const names = (await db.query('SELECT DISTINCT ad_name FROM ad_day WHERE video_id IS NULL AND ad_name > $1 ORDER BY ad_name LIMIT $2', [after, LINK_BATCH])).rows.map((r) => r.ad_name);
      if (!names.length) return total;
      after = names.at(-1);
      const a = await db.query(
        `UPDATE ad_day d SET video_id = m.video_id
           FROM (SELECT ad_name, min(video_id::text)::uuid AS video_id FROM video_ad WHERE ad_name = ANY($1) GROUP BY ad_name HAVING count(DISTINCT video_id) = 1) m
          WHERE d.video_id IS NULL AND d.ad_name = m.ad_name`,
        [names],
      );
      const b = await db.query(
        `UPDATE ad_day d SET video_id = v.id
           FROM video v
          WHERE d.video_id IS NULL AND d.ad_name = ANY($1) AND lower(btrim(split_part(d.ad_name, '|', 5))) = lower(v.code)`, // تقني: الخانة الخامسة (ترقيم SQL من 1)
        [names],
      );
      total += (a.rowCount ?? 0) + (b.rowCount ?? 0);
    }
  }

  async function store(rows, from, to, counters, refuse) {
    const seen = new Set();
    const clean = [];
    rows.forEach((r) => {
      counters.rows_in++;
      const c = cleanRow(r, from, to);
      if (c.reason) return refuse(c.reason);
      const k = `${c.name}\u0000${c.day}`;
      if (seen.has(k)) return refuse('duplicate');
      seen.add(k);
      c.hash = hashOf(c);
      clean.push(c);
    });
    for (let i = 0; i < clean.length; i += WRITE_CHUNK) {
      const part = clean.slice(i, i + WRITE_CHUNK);
      const names = part.map((c) => c.name);
      const days = part.map((c) => c.day);
      const old = new Map((await pool.query('SELECT ad_name, day::text AS day, row_hash FROM ad_day WHERE (ad_name, day) IN (SELECT * FROM unnest($1::text[], $2::date[]))', [names, days])).rows.map((r) => [`${r.ad_name}\u0000${r.day}`, r.row_hash]));
      const todo = [];
      const add = { stored: 0, updated: 0, unchanged: 0 };
      for (const c of part) {
        const prev = old.get(`${c.name}\u0000${c.day}`);
        if (prev === c.hash) add.unchanged++;
        else {
          todo.push(c);
          if (prev === undefined) add.stored++;
          else add.updated++;
        }
      }
      if (todo.length) {
        await pool.query(
          `INSERT INTO ad_day (ad_name, day, spend, orders, delivered, collected, engagement, row_hash)
           SELECT * FROM unnest($1::text[], $2::date[], $3::numeric[], $4::int[], $5::int[], $6::int[], $7::numeric[], $8::text[])
           ON CONFLICT (ad_name, day) DO UPDATE SET spend = EXCLUDED.spend, orders = EXCLUDED.orders, delivered = EXCLUDED.delivered,
             collected = EXCLUDED.collected, engagement = EXCLUDED.engagement, row_hash = EXCLUDED.row_hash, pulled_at = now()`,
          [todo.map((c) => c.name), todo.map((c) => c.day), todo.map((c) => c.spend), todo.map((c) => c.orders), todo.map((c) => c.delivered), todo.map((c) => c.collected), todo.map((c) => c.engagement), todo.map((c) => c.hash)],
        );
      }
      counters.stored += add.stored; // بعد نجاح الكتابة بس: السحبة الفاشلة ما بتدّعي شي ما انخزن
      counters.updated += add.updated;
      counters.unchanged += add.unchanged;
    }
  }

  async function execute(runId, from, to) {
    const counters = { rows_in: 0, stored: 0, updated: 0, unchanged: 0, refused: 0 };
    const refusals = [];
    let errorCode = null;
    try {
      const creds = await door();
      for (const [a, b] of windows(from, to)) {
        const rows = await pull(creds, a, b);
        await store(rows, a, b, counters, (reason) => {
          counters.refused++;
          if (refusals.length < REFUSAL_CAP) refusals.push([counters.rows_in, reason]);
        });
      }
    } catch (e) {
      errorCode = typeof e?.code === 'string' && /^[a-z_]+$/.test(e.code) ? e.code : 'internal';
    }
    let linked = 0;
    try {
      linked = await link(pool);
      if (refusals.length) {
        await pool.query('INSERT INTO sync_refusal (run_id, row_no, reason) SELECT $1, * FROM unnest($2::int[], $3::text[])', [runId, refusals.map((r) => r[0]), refusals.map((r) => r[1])]);
      }
    } catch {
      errorCode ??= 'internal';
    }
    // عند الفشل: rows_in = اللي انحسم فعلاً (مش كل اللي وصل)، فالأرقام صادقة؛ والحالة failed
    if (errorCode) counters.rows_in = counters.stored + counters.updated + counters.unchanged + counters.refused;
    await pool.query(
      `UPDATE sync_run SET state = $2, finished_at = now(), rows_in = $3, stored = $4, updated = $5, unchanged = $6, refused = $7, linked = $8, error = $9 WHERE id = $1 AND state = 'running'`,
      [runId, errorCode ? 'failed' : 'done', counters.rows_in, counters.stored, counters.updated, counters.unchanged, counters.refused, linked, errorCode],
    );
    await recordEvent(pool, { actor: 'system', verb: errorCode ? 'sync.fail' : 'sync.done', entity: 'ad_day', entityId: runId, summary: `${counters.stored}+${counters.updated}+${counters.unchanged}+${counters.refused}${errorCode ? ` ${errorCode}` : ''}` }).catch(() => {});
    await pool.query('DELETE FROM sync_run WHERE id IN (SELECT id FROM sync_run ORDER BY started_at DESC OFFSET $1)', [KEEP_RUNS]);
  }

  return {
    async recover() {
      await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE state = 'running'");
    },
    async drain() {
      await Promise.allSettled([...inflight]);
    },

    /** بيبدأ سحبة بالخلفية (202). days: كم يوم لورا (الافتراضي من إعداد sync.lookbackDays). */
    async run(by, { days } = {}) {
      if (days !== undefined && !(Number.isInteger(days) && days >= 1)) return fail(400, 'bad_days');
      const back = days ?? (await settings.get('sync.lookbackDays'));
      if (back > settings.def('sync.lookbackDays').max || Math.ceil(back / DOOR_MAX_DAYS) > MAX_CHUNKS) return fail(400, 'bad_days');
      const to = dayOf(now());
      const from = dayOf(now() - (back - 1) * DAY_MS);
      await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE state = 'running' AND started_at < now() - ($1 || ' milliseconds')::interval", [String(STALE_RUN_MS)]);
      let id;
      try {
        id = (await pool.query('INSERT INTO sync_run (started_by, from_day, to_day) VALUES ($1, $2, $3) RETURNING id', [by, from, to])).rows[0].id;
      } catch (e) {
        if (e?.code === '23505') return fail(409, 'already_running');
        throw e;
      }
      await recordEvent(pool, { actor: by, verb: 'sync.start', entity: 'ad_day', entityId: id, summary: `${from} → ${to}` }).catch(() => {}); // الحدث ما لازم يعلّق السحبة
      const job = execute(id, from, to).catch(async () => {
        await pool.query("UPDATE sync_run SET state = 'failed', finished_at = now(), error = 'internal' WHERE id = $1 AND state = 'running'", [id]).catch(() => {});
      });
      inflight.add(job);
      void job.finally(() => inflight.delete(job));
      return { status: 202, body: { id, from, to } };
    },

    async runs(limit) {
      const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, LIST_MAX) : KEEP_RUNS;
      return (await pool.query(`SELECT id, state, started_at AS "startedAt", finished_at AS "finishedAt", from_day::text AS "from", to_day::text AS "to", rows_in AS "in", stored, updated, unchanged, refused, linked, error FROM sync_run ORDER BY started_at DESC LIMIT $1`, [n])).rows;
    },
    async refusals(runId) {
      return (await pool.query('SELECT row_no AS "row", reason FROM sync_refusal WHERE run_id = $1 ORDER BY row_no LIMIT $2', [runId, LIST_MAX])).rows;
    },
    /** إعلانات بلا فيديو: اسم، أيام، صرف، طلبات (الأكبر صرفاً أولاً). */
    async unlinked(limit) {
      const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, LIST_MAX) : LIST_MAX;
      return (await pool.query(`SELECT ad_name AS "adName", count(*)::int AS days, sum(spend)::float8 AS spend, sum(orders)::int AS orders FROM ad_day WHERE video_id IS NULL GROUP BY ad_name ORDER BY sum(spend) DESC, ad_name LIMIT $1`, [n])).rows;
    },
    /** مجموع نتائج فيديو (بكوده)، أو null لو ما بنعرف الفيديو. */
    async videoTotals(code) {
      const v = (await pool.query('SELECT id, code FROM video WHERE lower(code) = lower($1)', [String(code)])).rows[0];
      if (!v) return null;
      const t = (await pool.query(`SELECT count(*)::int AS days, min(day)::text AS "firstDay", max(day)::text AS "lastDay", coalesce(sum(spend), 0)::float8 AS spend, coalesce(sum(orders), 0)::int AS orders, coalesce(sum(delivered), 0)::int AS delivered, coalesce(sum(collected), 0)::int AS collected FROM ad_day WHERE video_id = $1`, [v.id])).rows[0];
      return { code: v.code, ...t };
    },
    /** rows: كل الأيام المخزّنة، unlinked: أيام بلا فيديو (فهرس جزئي). */
    async counts() {
      return (await pool.query('SELECT (SELECT count(*) FROM ad_day)::int AS rows, (SELECT count(*) FROM ad_day WHERE video_id IS NULL)::int AS unlinked')).rows[0];
    },
  };
}
