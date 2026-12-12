// لوحة الشغل: كل المنفّذين (هيرمز · Claude) بياخدوا شغلهم من هون وبيسجّلوا نتيجته. ما حدا بيحكي مع حدا.
// الأخذ بقفل صف (FOR UPDATE SKIP LOCKED): اتنين بيأخدوا بنفس اللحظة ما بيطلعوا بنفس الشغلة. النتيجة: رابط درايف + سطر قصير.
// فشلت أو علقت (ما في نبضة) ← «بدّه إيد» + إشعار لأحمد. أنواع الشغل بيانات (server/jobtypes.json) مش كود.
import { recordEvent } from './events.mjs';

const BAD_INPUT = 422; // تقني: رموز HTTP للأخطاء المعروفة
const NOT_FOUND = 404; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const FORBIDDEN = 403; // تقني: رمز HTTP
const REF_RE = /^[A-Za-z0-9._|-]{1,100}$/;
const KEY_RE = /^[a-z][a-zA-Z0-9_]{0,39}$/;
// مفاتيح ممنوعة بالمحتوى: ما في بيانات زبائن على اللوحة (قاعدة زكي 3). فحص إضافي فوق الاتفاق، مش بديل عنه.
const CUSTOMER_KEY = /phone|mobile|tel|whats|address|street|customer|client|buyer|email|mail|fullname|^name$|first_?name|last_?name|هاتف|تلفون|عنوان|زبون|عميل|اسم/i;
const MAX_KEYS = 20; // تقني: أقصى عدد مفاتيح بمحتوى الشغلة
const MAX_VALUE = 300; // تقني: أقصى طول قيمة بالمحتوى
const MAX_REASON = 300; // تقني: طول سبب الفشل
const MAX_RESULT = 1000; // تقني: طول النتيجة القصيرة
const MAX_PROGRESS = 200; // تقني: طول سطر التقدّم
const MAX_URL = 500; // تقني: طول رابط الدرايف
const MAX_OPEN = 2000; // تقني: سقف الشغلات المفتوحة (منتظرة أو شغّالة أو بدّها إيد)
const MAX_LIST = 200; // تقني: أقصى عدد بالقائمة
const DEFAULT_LIST = 50; // تقني: العدد الافتراضي بالقائمة
const HEARTBEAT_DIV = 4; // تقني: النبضة المطلوبة = رُبع مدة العلوق
const DIGITS = /\d[\d\s-]{7,}\d/g; // تقني: ما يشبه رقم تلفون (8 خانات فأكتر) بيتغطّى بالنتيجة والسبب
export const STATUSES = ['queued', 'running', 'done', 'needs_hand', 'canceled'];

const err = (status, error) => Object.assign(new Error(error), { status });
const mask = (s) => String(s ?? '').replace(DIGITS, '••••');
const clip = (s, n) => mask(s).replace(/\p{Cc}/gu, ' ').trim().slice(0, n);

/** payload: كائن مسطّح قيمه نص/رقم/صح-غلط، ومفاتيحه مش أسماء بيانات زبون. */
export function cleanPayload(p) {
  if (p === undefined || p === null) return {};
  if (typeof p !== 'object' || Array.isArray(p)) throw err(BAD_INPUT, 'bad_payload');
  const keys = Object.keys(p);
  if (keys.length > MAX_KEYS) throw err(BAD_INPUT, 'bad_payload');
  const out = {};
  for (const k of keys) {
    if (!KEY_RE.test(k)) throw err(BAD_INPUT, 'bad_payload');
    if (CUSTOMER_KEY.test(k)) throw err(BAD_INPUT, 'customer_data');
    const v = p[k];
    if (typeof v === 'string') {
      if (v.length > MAX_VALUE) throw err(BAD_INPUT, 'bad_payload');
      out[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else throw err(BAD_INPUT, 'bad_payload');
  }
  return out;
}

/** الدور اللي بياخد من الصلاحيات: jobs:<role>. لو الصلاحيات فيها أكتر من دور لازم يتحدّد. */
export function rolesOf(scopes, roles) {
  return Object.keys(roles).filter((r) => scopes.includes(roles[r].scope));
}

export function createJobs({ pool, settings, types, notify = null }) {
  const TYPES = types.types;
  const ROLES = types.roles;
  const HOSTS = new Set(types.driveHosts ?? []);

  const view = (r, { full = false } = {}) => ({
    id: r.id,
    type: r.type,
    label: TYPES[r.type]?.label ?? r.type,
    status: r.status,
    role: r.role,
    ref: r.ref,
    payload: r.payload,
    attempts: r.attempts,
    ...(full
      ? { fallbackRole: r.fallback_role, putBy: r.put_by, putAt: r.put_at, queuedAt: r.queued_at, takenBy: r.taken_by, takenAt: r.taken_at, heartbeatAt: r.heartbeat_at, progress: r.progress, finishedAt: r.finished_at, driveUrl: r.drive_url, result: r.result, handReason: r.hand_reason, handAt: r.hand_at }
      : {}),
  });

  const driveOk = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === 'https:' && !x.username && !x.password && !x.port && HOSTS.has(x.hostname.toLowerCase()) && u.length <= MAX_URL;
    } catch {
      return false;
    }
  };

  async function inTx(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  // إشعار أحمد: سطر قصير بنوع الشغلة ومرجعها وسببها. فشل الإرسال ما بيعطّل شي ولا بيمنع التسجيل.
  async function alert(rows) {
    for (const r of rows) {
      const line = `${TYPES[r.type]?.label ?? r.type}${r.ref ? ` · ${r.ref}` : ''} — ${r.hand_reason ?? ''}`;
      const how = await Promise.resolve(notify ? notify.send(`بدّه إيد: ${line}`) : { sent: false }).then(
        (s) => (s.sent ? 'telegram' : 'board'),
        () => 'failed',
      );
      await recordEvent(pool, { actor: 'system', verb: 'job.alert', entity: 'job', entityId: r.id, summary: `${how}: ${line}` }).catch(() => {});
    }
  }

  return {
    types: () => Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { label: v.label, role: v.role, fallbackRole: v.fallbackRole ?? null }])),
    roles: () => Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { label: v.label }])),

    async put({ type, ref, payload }, actor) {
      const def = TYPES[type];
      if (typeof type !== 'string' || !def) throw err(BAD_INPUT, 'bad_type');
      if (ref !== undefined && ref !== null && (typeof ref !== 'string' || !REF_RE.test(ref))) throw err(BAD_INPUT, 'bad_ref');
      const data = cleanPayload(payload);
      return inTx(async (c) => {
        const open = Number((await c.query("SELECT count(*) FROM job WHERE status IN ('queued','running','needs_hand')")).rows[0].count);
        if (open >= MAX_OPEN) throw err(CONFLICT, 'too_many');
        const r = (await c.query('INSERT INTO job (type, role, fallback_role, ref, payload, put_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [type, def.role, def.fallbackRole ?? null, ref ?? null, data, actor])).rows[0];
        await recordEvent(c, { actor, verb: 'job.put', entity: 'job', entityId: r.id, summary: `${type}${r.ref ? ` ${r.ref}` : ''}` });
        return view(r, { full: true });
      });
    },

    /** يأخذ أقدم شغلة لهالدور. بيرجّع null لو ما في. شغلة «بدّه إيد» اللي دورها البديل هالدور بتنأخذ كمان (لقطات ← Claude). */
    async take({ role, types: only }, actor) {
      if (!ROLES[role]) throw err(FORBIDDEN, 'forbidden');
      let list = Object.keys(TYPES);
      if (only !== undefined) {
        if (!Array.isArray(only) || only.length > list.length || !only.every((t) => typeof t === 'string')) throw err(BAD_INPUT, 'bad_type');
        list = list.filter((t) => only.includes(t));
      }
      const stuckMin = await settings.get('jobs.stuckMinutes');
      return inTx(async (c) => {
        const r = (
          await c.query(
            `WITH pick AS (
               SELECT id, status AS was FROM job
                WHERE type = ANY($3) AND ((status = 'queued' AND role = $1) OR (status = 'needs_hand' AND fallback_role = $1))
                ORDER BY queued_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
             UPDATE job j SET status = 'running', role = $1, taken_by = $2, taken_at = now(), heartbeat_at = now(), progress = NULL, attempts = j.attempts + 1, hand_reason = NULL, hand_at = NULL
               FROM pick WHERE j.id = pick.id RETURNING j.*, pick.was`,
            [role, actor, list],
          )
        ).rows[0];
        if (!r) return null;
        await recordEvent(c, { actor, verb: 'job.take', entity: 'job', entityId: r.id, summary: `${r.type}${r.ref ? ` ${r.ref}` : ''}${r.was === 'needs_hand' ? ' (بديل)' : ''}` });
        return { ...view(r), viaFallback: r.was === 'needs_hand', heartbeatEveryMinutes: Math.max(1, Math.floor(stuckMin / HEARTBEAT_DIV)) };
      });
    },

    async heartbeat(id, actor, progress) {
      const p = progress === undefined ? null : clip(progress, MAX_PROGRESS);
      return inTx(async (c) => {
        const cur = (await c.query('SELECT status, taken_by, hand_reason, progress FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        const alive = cur.status === 'running' || (cur.status === 'needs_hand' && cur.hand_reason === 'stuck');
        if (cur.taken_by !== actor || !alive) throw err(CONFLICT, 'not_yours');
        const revive = cur.status === 'needs_hand';
        const r = (await c.query("UPDATE job SET status = 'running', heartbeat_at = now(), progress = COALESCE($2, progress), hand_reason = NULL, hand_at = NULL WHERE id = $1 RETURNING *", [id, p])).rows[0];
        if (revive || (p && p !== cur.progress)) await recordEvent(c, { actor, verb: revive ? 'job.revive' : 'job.progress', entity: 'job', entityId: id, summary: p ?? '' });
        return view(r, { full: true });
      });
    },

    async finish(id, actor, { driveUrl, result }) {
      const url = typeof driveUrl === 'string' ? driveUrl.trim() : '';
      if (url && !driveOk(url)) throw err(BAD_INPUT, 'bad_drive_url');
      return inTx(async (c) => {
        const cur = (await c.query('SELECT type, status, taken_by, hand_reason FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        // الأخذ الأول بيقدر ينهيها حتى لو انحسبت عالقة طالما حدا ما أخدها بدله
        const open = cur.status === 'running' || (cur.status === 'needs_hand' && cur.hand_reason === 'stuck');
        if (cur.taken_by !== actor || !open) throw err(CONFLICT, 'not_yours');
        if (!url && TYPES[cur.type]?.driveRequired) throw err(BAD_INPUT, 'drive_url_required');
        const r = (await c.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $2, result = $3, progress = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 RETURNING *", [id, url || null, clip(result ?? '', MAX_RESULT) || null])).rows[0];
        await recordEvent(c, { actor, verb: 'job.finish', entity: 'job', entityId: id, summary: `${r.type}${r.ref ? ` ${r.ref}` : ''}` });
        return view(r, { full: true });
      });
    },

    async fail(id, actor, reason) {
      const why = clip(reason, MAX_REASON);
      if (!why) throw err(BAD_INPUT, 'reason_required');
      const row = await inTx(async (c) => {
        const cur = (await c.query('SELECT status, taken_by, hand_reason FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        if (cur.taken_by !== actor || cur.status !== 'running') throw err(CONFLICT, 'not_yours');
        const r = (await c.query("UPDATE job SET status = 'needs_hand', hand_reason = $2, hand_at = now(), notified_at = now(), progress = NULL WHERE id = $1 RETURNING *", [id, why])).rows[0];
        await recordEvent(c, { actor, verb: 'job.fail', entity: 'job', entityId: id, summary: why });
        return r;
      });
      await alert([row]);
      return view(row, { full: true });
    },

    /** الكنس: شغّالة بلا نبضة أكتر من المدة ← «بدّه إيد»؛ منتظرة بلا حدا يأخذها أكتر من المدة ← «بدّه إيد» (غالباً هيرمز واقف). */
    async sweep() {
      const stuckMin = await settings.get('jobs.stuckMinutes');
      const waitMin = await settings.get('jobs.waitingMinutes');
      const moved = await inTx(async (c) => {
        const a = (await c.query("UPDATE job SET status = 'needs_hand', hand_reason = 'stuck', hand_at = now(), notified_at = now() WHERE status = 'running' AND heartbeat_at < now() - make_interval(mins => $1) RETURNING *", [stuckMin])).rows;
        const b = (await c.query("UPDATE job SET status = 'needs_hand', hand_reason = 'not_taken', hand_at = now(), notified_at = now() WHERE status = 'queued' AND queued_at < now() - make_interval(mins => $1) RETURNING *", [waitMin])).rows;
        for (const r of [...a, ...b]) await recordEvent(c, { actor: 'system', verb: 'job.hand', entity: 'job', entityId: r.id, summary: r.hand_reason });
        return [...a, ...b];
      });
      await alert(moved);
      return moved.length;
    },

    // ---- أحمد (جلسة) بس
    async requeue(id, actor) {
      return inTx(async (c) => {
        const cur = (await c.query('SELECT type, status FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        if (cur.status !== 'needs_hand' && cur.status !== 'canceled') throw err(CONFLICT, 'bad_state');
        const def = TYPES[cur.type];
        if (!def) throw err(CONFLICT, 'bad_state');
        const r = (await c.query("UPDATE job SET status = 'queued', role = $2, queued_at = now(), taken_by = NULL, taken_at = NULL, heartbeat_at = NULL, progress = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 RETURNING *", [id, def.role])).rows[0];
        await recordEvent(c, { actor, verb: 'job.requeue', entity: 'job', entityId: id, summary: r.type });
        return view(r, { full: true });
      });
    },
    async cancel(id, actor) {
      return inTx(async (c) => {
        const r = (await c.query("UPDATE job SET status = 'canceled', taken_by = NULL WHERE id = $1 AND status IN ('queued','running','needs_hand') RETURNING *", [id])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await recordEvent(c, { actor, verb: 'job.cancel', entity: 'job', entityId: id, summary: r.type });
        return view(r, { full: true });
      });
    },
    /** أحمد (أو الشغل اللي سوّاه بإيده) سكّر شغلة «بدّه إيد» */
    async markDone(id, actor, { driveUrl, result }) {
      const url = typeof driveUrl === 'string' ? driveUrl.trim() : '';
      if (url && !driveOk(url)) throw err(BAD_INPUT, 'bad_drive_url');
      return inTx(async (c) => {
        const r = (await c.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $2, result = $3, taken_by = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 AND status = 'needs_hand' RETURNING *", [id, url || null, clip(result ?? '', MAX_RESULT) || null])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await recordEvent(c, { actor, verb: 'job.done_by_hand', entity: 'job', entityId: id, summary: r.type });
        return view(r, { full: true });
      });
    },

    async list({ status, type, limit } = {}) {
      if (status !== undefined && status !== null && status !== '' && !STATUSES.includes(status)) throw err(BAD_INPUT, 'bad_status');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : DEFAULT_LIST;
      const rows = (await pool.query('SELECT * FROM job WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR type = $2) ORDER BY put_at DESC, id LIMIT $3', [status || null, type || null, n])).rows;
      return rows.map((r) => view(r, { full: true }));
    },
    /** عدّاد كل حالة (لبطاقة لوحة الشغل) + آخر نداء من كل دور */
    async summary() {
      const rows = (await pool.query('SELECT status, count(*)::int AS n FROM job GROUP BY status')).rows;
      return Object.fromEntries(STATUSES.map((s) => [s, rows.find((r) => r.status === s)?.n ?? 0]));
    },
    async get(id) {
      const r = (await pool.query('SELECT * FROM job WHERE id = $1', [id])).rows[0];
      return r ? view(r, { full: true }) : null;
    },
  };
}
