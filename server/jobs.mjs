// لوحة الشغل: كل المنفّذين (هيرمز · Claude) بياخدوا شغلهم من هون وبيسجّلوا نتيجته. ما حدا بيحكي مع حدا.
// الأخذ بقفل صف (FOR UPDATE SKIP LOCKED): اتنين بيأخدوا بنفس اللحظة ما بيطلعوا بنفس الشغلة. النتيجة: رابط درايف + سطر قصير.
// فشلت أو علقت (ما في نبضة) ← «بدّه إيد» + إشعار لأحمد. أنواع الشغل والأدوار بيانات (server/jobtypes.json) مش كود.
import { recordEvent } from './events.mjs';

const BAD_INPUT = 422; // تقني: رموز HTTP للأخطاء المعروفة
const NOT_FOUND = 404; // تقني: رمز HTTP
const CONFLICT = 409; // تقني: رمز HTTP
const INTERNAL = 500; // تقني: رمز HTTP
const FORBIDDEN = 403; // تقني: رمز HTTP
const REF_RE = /^[A-Za-z0-9._-]{1,100}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^[a-z][a-zA-Z0-9_]{0,39}$/;
// مفاتيح ممنوعة بالمحتوى: ما في بيانات زبائن على اللوحة (قاعدة زكي 3). فحص إضافي فوق الاتفاق، مش بديل عنه.
const CUSTOMER_KEY = /phone|mobile|^tel$|telephone|whats|msisdn|^cell|address|^addr|street|city|location|customer|client|buyer|contact|recipient|receiver|email|^mail|fullname|^name$|first_?name|last_?name|^number$/i;
const MAX_KEYS = 20; // تقني: أقصى عدد مفاتيح بمحتوى الشغلة
const MAX_VALUE = 300; // تقني: أقصى طول قيمة بالمحتوى
const MAX_PAYLOAD = 2000; // تقني: أقصى حجم محتوى الشغلة (نفس قيد القاعدة)
const MAX_REASON = 300; // تقني: طول سبب الفشل
const MAX_RESULT = 1000; // تقني: طول النتيجة القصيرة
const MAX_PROGRESS = 200; // تقني: طول سطر التقدّم
const MAX_URL = 500; // تقني: طول رابط الدرايف
const MAX_OPEN = 2000; // تقني: سقف الشغلات المفتوحة (منتظرة أو شغّالة أو بدّها إيد)
const MAX_LIST = 200; // تقني: أقصى عدد بالقائمة
const DEFAULT_LIST = 50; // تقني: العدد الافتراضي بالقائمة
const HEARTBEAT_DIV = 4; // تقني: النبضة المطلوبة = رُبع مدة العلوق
const DONE_HOURS = 24; // وحدة: «خلصت» بالعدّادات = آخر 24 ساعة (الجدول بيكبر ومش بيتمسح)
const ALERT_LINES = 5; // تقني: أقصى أسطر بتفصيل الإشعار الواحد
const ALERT_BURST = 5; // تقني: أقصى إشعارات تيليجرام بالدقيقة (بعدها بتنسجّل بالأحداث وبتظهر باللوحة بس)
const ALERT_WINDOW_MS = 60000; // وحدة: نافذة سقف الإشعارات، ميلي ثانية
const NUM_KEY_SPACE = 2; // تقني: jsonb بيزيد فراغ بعد كل نقطتين وفاصلة (قياس الحجم بالقاعدة أكبر)
const CTRL = /[\p{Cc}\p{Cs}]/u; // رموز تحكم أو نص نصف مكسور (surrogate)
const CTRL_ALL = /\p{Cc}/gu;
// ما يشبه رقم تلفون: 8 خانات فأكتر (أي نظام أرقام) وبينها أي فواصل غير حرف أو رقم. النص بينطبّع (NFKC) وبتنشال الرموز الخفية قبل الفحص.
// حد معروف: رمز فيه 8 أرقام ورا بعض (V-20240501 أو تاريخ 2026-05-01) بينرفض.
const PHONE = '\\p{Nd}(?:[^\\p{L}\\p{N}]*\\p{Nd}){7,}';
export const STATUSES = ['queued', 'running', 'done', 'needs_hand', 'canceled'];

const err = (status, error) => Object.assign(new Error(error), { status });
const clean = (s) => String(s ?? '').toWellFormed().normalize('NFKC').replace(/\p{Cf}/gu, '').replace(CTRL_ALL, ' ');
const mask = (s) => clean(s).replace(new RegExp(PHONE, 'gu'), '••••');
export const looksPhone = (s) => new RegExp(PHONE, 'u').test(clean(s));
// قص بالحروف الكاملة (مش بنص نصف الـsurrogate)
const cut = (s, n) => Array.from(s).slice(0, n).join('');
const clip = (s, n) => cut(mask(s).trim(), n);

/** payload: كائن مسطّح قيمه نص/رقم/صح-غلط، ومفاتيحه مش أسماء بيانات زبون، وحجمه تحت الحد. */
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
      if (v.length > MAX_VALUE || CTRL.test(v)) throw err(BAD_INPUT, 'bad_payload');
      if (looksPhone(v)) throw err(BAD_INPUT, 'customer_data');
      out[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v) && !String(v).includes('e')) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
    else throw err(BAD_INPUT, 'bad_payload');
  }
  if (JSON.stringify(out).length + keys.length * NUM_KEY_SPACE > MAX_PAYLOAD) throw err(BAD_INPUT, 'bad_payload');
  return out;
}

/** الدور اللي بياخد من الصلاحيات: scope الدور بالبيانات. لو الصلاحيات فيها أكتر من دور لازم يتحدّد. */
export function rolesOf(scopes, roles) {
  return Object.keys(roles).filter((r) => scopes.includes(roles[r].scope));
}

export function createJobs({ pool, settings, types, notify = null }) {
  const TYPES = types.types;
  const ROLES = types.roles;
  const HOSTS = new Set(types.driveHosts ?? []);
  const REASONS = types.reasons ?? {};
  let gate = null; // معلّق من البوابات: { before(c,row), after(c,row) } (خطوة 4)
  const def = (t) => (typeof t === 'string' && Object.hasOwn(TYPES, t) ? TYPES[t] : null);

  // إيميل أحمد (من الجلسة) ما بيطلع للتوكنات: بس اسم توكن أو «owner»
  const who = (a) => (a && !String(a).startsWith('token:') ? 'owner' : a);
  const view = (r, { full = false } = {}) => ({
    id: r.id,
    type: r.type,
    label: def(r.type)?.label ?? r.type,
    status: r.status,
    role: r.role,
    ref: r.ref,
    payload: r.payload,
    attempts: r.attempts,
    ...(full
      ? { fallbackRole: r.fallback_role, putBy: who(r.put_by), putAt: r.put_at, queuedAt: r.queued_at, takenBy: who(r.taken_by), takenAt: r.taken_at, heartbeatAt: r.heartbeat_at, progress: r.progress, finishedAt: r.finished_at, driveUrl: r.drive_url, result: r.result, handKind: r.hand_kind, handReason: r.hand_reason, handAt: r.hand_at }
      : {}),
  });

  const driveOk = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === 'https:' && !x.username && !x.password && !x.port && HOSTS.has(x.hostname.toLowerCase()) && x.href.length <= MAX_URL && !/\s/.test(x.href);
    } catch {
      return false;
    }
  };
  const goodUrl = (u) => {
    const url = typeof u === 'string' ? u.trim() : '';
    if (url && !driveOk(url)) throw err(BAD_INPUT, 'bad_drive_url');
    return url ? new URL(url).href : '';
  };
  const needId = (id) => {
    if (typeof id !== 'string' || !UUID.test(id)) throw err(NOT_FOUND, 'not_found');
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

  const lineOf = (r) => `${def(r.type)?.label ?? r.type}${r.ref ? ` · ${r.ref}` : ''} — ${r.hand_kind === 'stuck' ? (REASONS.stuck ?? 'stuck') : (r.hand_reason ?? '')}`;

  // إشعار أحمد: رسالة وحدة قصيرة لكل دفعة (مش رسالة لكل شغلة: انقطاع هيرمز ساعة ما بيعمل فيضان). فشل الإرسال ما بيعطّل شي.
  const sentAt = [];
  async function alert(rows, head) {
    if (!rows.length) return;
    const nowMs = Date.now();
    while (sentAt.length && nowMs - sentAt[0] > ALERT_WINDOW_MS) sentAt.shift();
    const muted = sentAt.length >= ALERT_BURST; // فيضان (منفّذ بيفشّل بحلقة): ما بنبعت، بس بنسجّل
    if (!muted) sentAt.push(nowMs);
    const lines = rows.slice(0, ALERT_LINES).map(lineOf);
    const more = rows.length > ALERT_LINES ? [`… +${rows.length - ALERT_LINES}`] : [];
    const text = [head, ...lines, ...more].join('\n');
    const how = muted ? 'muted' : await Promise.resolve(notify ? notify.send(text) : { sent: false }).then(
      (s) => (s.sent ? 'telegram' : 'board'),
      () => 'failed',
    );
    await recordEvent(pool, { actor: 'system', verb: 'job.alert', entity: 'job', entityId: rows[0].id, summary: `${how}: ${rows.length}` }).catch(() => {});
  }

  return {
    /** رابط درايف مفحوص (https وأماكن مسموحة) أو '' ؛ بيرمي bad_drive_url */
    driveUrl: (u) => goodUrl(u),
    /** هل شغلات هالنوع بتصنّف وتسمّي قطع البنك (classify_piece)؟ */
    classifies: (type) => def(type)?.classifies === true,
    /** هل هالنوع إله بوابة فحص قبل الإنهاء؟ */
    gate: (type) => def(type)?.gate === true,
    setGate(g) {
      gate = g;
    },
    /** هل شغلة هالنوع مونتاج تركيبة من المجمّع (مربوطة بالتركيبة بـcombo.job_id)؟ */
    assembles: (type) => def(type)?.assembles === true,
    /** مصدر القطع اللي بتطلّعها شغلة من هالنوع (real/ai) أو null */
    produces: (type) => (typeof def(type)?.produces === 'string' && /^[a-z][a-z_]{1,19}$/.test(def(type).produces) ? def(type).produces : null), // المصادر المسموحة بتتفحص عند الإقلاع من piecetypes.json
    types: () => Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { label: v.label, role: v.role, fallbackRole: v.fallbackRole ?? null }])),
    roles: () => Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { label: v.label, scope: v.scope }])),
    /** مفتاح لكل دور: الاسم والصلاحيات من البيانات */
    // مفتاح لكل دور بالبيانات + مفاتيح إضافية مش أدوار شغل (ميوز: روابط بس). العنوان بيطلع مع كل مفتاح.
    roleKeys: () => ({
      ...Object.fromEntries(Object.entries(ROLES).filter(([, v]) => v.key).map(([k, v]) => [k, { name: v.key.name, scopes: v.key.scopes, label: v.label ?? k }])),
      ...Object.fromEntries(Object.entries(types.extraKeys ?? {}).filter(([k, v]) => !Object.hasOwn(ROLES, k) && v?.key).map(([k, v]) => [k, { name: v.key.name, scopes: v.key.scopes, label: v.label ?? k }])),
    }),

    /** client اختياري: بيشتغل داخل معاملة المنادي (الشغلة والتغيير اللي معها بيثبتوا أو بيرجعوا مع بعض) */
    async put({ type, ref, payload }, actor, client = null) {
      const d = def(type);
      if (!d) throw err(BAD_INPUT, 'bad_type');
      if (ref !== undefined && ref !== null && (typeof ref !== 'string' || !REF_RE.test(ref) || looksPhone(ref))) throw err(BAD_INPUT, 'bad_ref');
      const data = cleanPayload(payload);
      return (client ? (fn) => fn(client) : inTx)(async (c) => {
        const open = Number((await c.query("SELECT count(*) FROM job WHERE status IN ('queued','running','needs_hand')")).rows[0].count);
        if (open >= MAX_OPEN) throw err(CONFLICT, 'too_many');
        // clock_timestamp مش now(): شغلات بمعاملة وحدة (سلسلة المونتاج) لازم تنأخذ بترتيب وضعها
        const r = (await c.query('INSERT INTO job (type, role, fallback_role, ref, payload, put_by, put_at, queued_at) VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp(), clock_timestamp()) RETURNING *', [type, d.role, d.fallbackRole ?? null, ref ?? null, data, actor])).rows[0];
        await recordEvent(c, { actor, verb: 'job.put', entity: 'job', entityId: r.id, summary: `${type}${r.ref ? ` ${r.ref}` : ''}` });
        return view(r, { full: true });
      });
    },

    /** يأخذ أقدم شغلة لهالدور. بيرجّع null لو ما في. شغلة «بدّه إيد» (أو منتظرة أكتر من jobs.waitingMinutes) اللي دورها البديل هالدور بتنأخذ كمان (وشغل الدور نفسه أول) (أي نوع بديله هالدور، مثلاً Claude)، بس مش اللي فشلت عنده. */
    async take({ role, types: only }, actor) {
      if (typeof role !== 'string' || !Object.hasOwn(ROLES, role)) throw err(FORBIDDEN, 'forbidden');
      let list = Object.keys(TYPES);
      if (only !== undefined) {
        if (!Array.isArray(only) || only.length > list.length || !only.every((t) => typeof t === 'string')) throw err(BAD_INPUT, 'bad_type');
        list = list.filter((t) => only.includes(t));
      }
      const stuckMin = await settings.get('jobs.stuckMinutes');
      const waitMin = await settings.get('jobs.waitingMinutes'); // منتظرة وما حدا أخدها هالمدة: البديل بياخدها كمان (قاعدة أحمد: أي خطوة عالقة بتنعمل)؛ شغل الدور نفسه أول
      return inTx(async (c) => {
        const r = (
          await c.query(
            `WITH pick AS (
               SELECT id, status AS was, role AS was_role FROM job
                WHERE type = ANY($3) AND ((status = 'queued' AND role = $1)
                   OR (status = 'queued' AND fallback_role = $1 AND role <> $1 AND queued_at < now() - make_interval(mins => $4))
                   OR (status = 'needs_hand' AND fallback_role = $1 AND role <> $1))
                ORDER BY (role <> $1), queued_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
             UPDATE job j SET status = 'running', role = $1, taken_by = $2, taken_at = now(), heartbeat_at = now(), progress = NULL, attempts = j.attempts + 1, hand_kind = NULL, hand_reason = NULL, hand_at = NULL, notified_at = NULL
               FROM pick WHERE j.id = pick.id RETURNING j.*, pick.was, pick.was_role`,
            [role, actor, list, waitMin],
          )
        ).rows[0];
        if (!r) return null;
        await recordEvent(c, { actor, verb: 'job.take', entity: 'job', entityId: r.id, summary: `${r.type}${r.ref ? ` ${r.ref}` : ''}${r.was === 'needs_hand' ? ' (fallback)' : r.was_role !== role ? ' (fallback, waiting)' : ''}` });
        return { ...view(r), viaFallback: r.was === 'needs_hand' || r.was_role !== role, heartbeat_every_minutes: Math.max(1, Math.floor(stuckMin / HEARTBEAT_DIV)) };
      });
    },

    async heartbeat(id, actor, progress) {
      needId(id);
      const p = progress === undefined || progress === null ? null : clip(progress, MAX_PROGRESS) || null;
      return inTx(async (c) => {
        const cur = (await c.query('SELECT status, taken_by, hand_kind, progress FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        const alive = cur.status === 'running' || (cur.status === 'needs_hand' && cur.hand_kind === 'stuck');
        if (cur.taken_by !== actor || !alive) throw err(CONFLICT, 'not_yours');
        const revive = cur.status === 'needs_hand';
        const r = (await c.query("UPDATE job SET status = 'running', heartbeat_at = now(), progress = COALESCE($2, progress), hand_kind = NULL, hand_reason = NULL, hand_at = NULL, notified_at = NULL WHERE id = $1 RETURNING *", [id, p])).rows[0];
        if (revive || (p && p !== cur.progress)) await recordEvent(c, { actor, verb: revive ? 'job.revive' : 'job.progress', entity: 'job', entityId: id, summary: p ?? '' });
        return view(r, { full: true });
      });
    },

    async finish(id, actor, { driveUrl, result }) {
      needId(id);
      const url = goodUrl(driveUrl);
      return inTx(async (c) => {
        const cur = (await c.query('SELECT type, status, taken_by, hand_kind FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        // الأخذ الأول بيقدر ينهيها حتى لو انحسبت عالقة طالما حدا ما أخدها بدله
        const open = cur.status === 'running' || (cur.status === 'needs_hand' && cur.hand_kind === 'stuck');
        if (cur.taken_by !== actor || !open) throw err(CONFLICT, 'not_yours');
        if (!url && def(cur.type)?.driveRequired) throw err(BAD_INPUT, 'drive_url_required');
        if (def(cur.type)?.gate) {
          if (!gate) throw err(INTERNAL, 'gate_missing'); // ما بنفتح البوابة بصمت لو انقطع تركيبها
          await gate.before(c, { id, type: cur.type });
        }
        const r = (await c.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $2, result = $3, progress = NULL, hand_kind = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 RETURNING *", [id, url || null, clip(result ?? '', MAX_RESULT) || null])).rows[0];
        await recordEvent(c, { actor, verb: 'job.finish', entity: 'job', entityId: id, summary: `${r.type}${r.ref ? ` ${r.ref}` : ''}` });
        if (gate && def(r.type)?.gate && gate.after) await gate.after(c, { id, type: r.type });
        return view(r, { full: true });
      });
    },

    async fail(id, actor, reason) {
      needId(id);
      const why = clip(reason, MAX_REASON);
      if (!why) throw err(BAD_INPUT, 'reason_required');
      const row = await inTx(async (c) => {
        const cur = (await c.query('SELECT status, taken_by, hand_kind FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        const open = cur.status === 'running' || (cur.status === 'needs_hand' && cur.hand_kind === 'stuck'); // اللي علّقه الكنس بيقدر يبلّغ فشله كمان
        if (cur.taken_by !== actor || !open) throw err(CONFLICT, 'not_yours');
        const r = (await c.query("UPDATE job SET status = 'needs_hand', hand_kind = 'failed', hand_reason = $2, hand_at = now(), notified_at = now(), progress = NULL WHERE id = $1 RETURNING *", [id, why])).rows[0];
        await recordEvent(c, { actor, verb: 'job.fail', entity: 'job', entityId: id, summary: why });
        return r;
      });
      void alert([row], REASONS.head ?? 'needs a hand'); // بدون انتظار: المنفّذ ما بيستنى تيليجرام
      return view(row, { full: true });
    },

    /**
     * الكنس: شغّالة بلا نبضة أكتر من jobs.stuckMinutes ← «بدّه إيد» (إشعار وحدة للدفعة).
     * منتظرة وما حدا أخدها أكتر من jobs.waitingMinutes (غالباً المنفّذ واقف) ← تنبيه مرة وحدة بس، وبتضل منتظرة.
     */
    async sweep() {
      const stuckMin = await settings.get('jobs.stuckMinutes');
      const waitMin = await settings.get('jobs.waitingMinutes'); // منتظرة وما حدا أخدها هالمدة: البديل بياخدها كمان (قاعدة أحمد: أي خطوة عالقة بتنعمل)؛ شغل الدور نفسه أول
      const { stuck, waiting } = await inTx(async (c) => {
        const a = (await c.query("UPDATE job SET status = 'needs_hand', hand_kind = 'stuck', hand_at = now(), notified_at = now() WHERE status = 'running' AND heartbeat_at < now() - make_interval(mins => $1) RETURNING *", [stuckMin])).rows;
        const b = (await c.query("UPDATE job SET notified_at = now() WHERE status = 'queued' AND notified_at IS NULL AND queued_at < now() - make_interval(mins => $1) RETURNING *", [waitMin])).rows;
        if (a.length) await recordEvent(c, { actor: 'system', verb: 'job.hand', entity: 'job', entityId: a[0].id, summary: `stuck: ${a.length}` });
        if (b.length) await recordEvent(c, { actor: 'system', verb: 'job.waiting', entity: 'job', entityId: b[0].id, summary: `waiting: ${b.length}` });
        return { stuck: a, waiting: b };
      });
      await alert(stuck, REASONS.head ?? 'needs a hand');
      await alert(waiting.map((r) => ({ ...r, hand_kind: 'failed', hand_reason: REASONS.waiting ?? 'waiting' })), REASONS.headWaiting ?? 'waiting jobs');
      return stuck.length + waiting.length;
    },

    // ---- أحمد (جلسة) بس
    async requeue(id, actor) {
      needId(id);
      return inTx(async (c) => {
        const cur = (await c.query('SELECT type, status FROM job WHERE id = $1 FOR UPDATE', [id])).rows[0];
        if (!cur) throw err(NOT_FOUND, 'not_found');
        if (cur.status !== 'needs_hand' && cur.status !== 'canceled') throw err(CONFLICT, 'bad_state');
        const d = def(cur.type);
        if (!d) throw err(CONFLICT, 'bad_state');
        const r = (await c.query("UPDATE job SET status = 'queued', role = $2, queued_at = now(), taken_by = NULL, taken_at = NULL, heartbeat_at = NULL, progress = NULL, hand_kind = NULL, hand_reason = NULL, hand_at = NULL, notified_at = NULL WHERE id = $1 RETURNING *", [id, d.role])).rows[0];
        await recordEvent(c, { actor, verb: 'job.requeue', entity: 'job', entityId: id, summary: r.type });
        return view(r, { full: true });
      });
    },
    async cancel(id, actor) {
      needId(id);
      return inTx(async (c) => {
        const r = (await c.query("UPDATE job SET status = 'canceled', taken_by = NULL, hand_kind = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 AND status IN ('queued','running','needs_hand') RETURNING *", [id])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await recordEvent(c, { actor, verb: 'job.cancel', entity: 'job', entityId: id, summary: r.type });
        return view(r, { full: true });
      });
    },
    /** أحمد (أو الشغل اللي سوّاه بإيده) سكّر شغلة «بدّه إيد» */
    async markDone(id, actor, { driveUrl, result }) {
      needId(id);
      const url = goodUrl(driveUrl);
      return inTx(async (c) => {
        const r = (await c.query("UPDATE job SET status = 'done', finished_at = now(), drive_url = $2, result = $3, taken_by = NULL, hand_kind = NULL, hand_reason = NULL, hand_at = NULL WHERE id = $1 AND status = 'needs_hand' RETURNING *", [id, url || null, clip(result ?? '', MAX_RESULT) || null])).rows[0];
        if (!r) throw err(NOT_FOUND, 'not_found');
        await recordEvent(c, { actor, verb: 'job.done_by_hand', entity: 'job', entityId: id, summary: r.type });
        if (gate && def(r.type)?.gate && gate.after) await gate.after(c, { id, type: r.type }); // أحمد سكّرها بإيده: بتتخطى الفحص بس التركيبة بتتقدّم لـ«بيستنى مشاهدة»
        return view(r, { full: true });
      });
    },

    async list({ status, type, limit } = {}) {
      if (status !== undefined && status !== null && status !== '' && !STATUSES.includes(status)) throw err(BAD_INPUT, 'bad_status');
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : DEFAULT_LIST;
      const rows = (await pool.query('SELECT * FROM job WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR type = $2) ORDER BY put_at DESC, id LIMIT $3', [status || null, type || null, n])).rows;
      return rows.map((r) => view(r, { full: true }));
    },
    /**
     * حالة تنزيل كل رابط (من آخر شغلة `download` إلو: payload.source = كود الرابط): بالطابور · عم ينزل · نزل · فشل (ومعه السبب) · بدّه إيد (علق) · انلغى.
     * «ما نزلوا» = اللي آخر شغلة إلهم فشلت أو علقت أو انلغت (ولا رابط بيضيع ساكت). الفاشل بياخده Claude تلقائياً كمحاولة تانية (قاعدة أحمد).
     */
    async downloads({ limit } = {}) {
      const n = Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIST) : MAX_LIST;
      // آخر شغلة لكل رابط (الفهرس job_download_src_idx)، والحالة بالقاعدة عشان العدّ يشمل كل الروابط مش بس الأحدث
      const LATEST = "SELECT DISTINCT ON (payload->>'source') payload->>'source' AS link, id, status, hand_kind, hand_reason, attempts, put_at, finished_at, CASE WHEN status = 'needs_hand' AND hand_kind = 'stuck' THEN 'stuck' WHEN status = 'needs_hand' THEN 'failed' ELSE status END AS state FROM job WHERE type = 'download' AND payload ? 'source' ORDER BY payload->>'source', put_at DESC, id DESC";
      const counts = { queued: 0, running: 0, done: 0, failed: 0, stuck: 0, canceled: 0 };
      for (const r of (await pool.query(`WITH l AS (${LATEST}) SELECT state, count(*)::int AS n FROM l GROUP BY state`)).rows) counts[r.state] = r.n;
      // اللي ما نزل أول (ما بيطيح برّا الحدّ مهما كثرت الروابط)، وبعدها الأحدث
      const rows = (await pool.query(`WITH l AS (${LATEST}) SELECT * FROM l ORDER BY (state IN ('failed', 'stuck', 'canceled')) DESC, put_at DESC LIMIT $1`, [n])).rows;
      const links = rows.map((r) => ({ link: r.link, state: r.state, reason: r.state === 'failed' ? (r.hand_reason ?? null) : null, attempts: r.attempts, jobId: r.id, at: r.finished_at ?? r.put_at }));
      return { counts, notDownloaded: links.filter((l) => l.state === 'failed' || l.state === 'stuck' || l.state === 'canceled'), links };
    },

    /** عدّادات: المفتوحة (منتظرة/شغّالة/بدّها إيد) من فهرسها، و«خلصت» لآخر 24 ساعة بس (ما بنعدّ التاريخ كله كل 15 ثانية) */
    async summary() {
      const open = (await pool.query("SELECT status, count(*)::int AS n FROM job WHERE status IN ('queued','running','needs_hand') GROUP BY status")).rows;
      const done = (await pool.query("SELECT count(*)::int AS n FROM job WHERE status = 'done' AND finished_at > now() - make_interval(hours => $1)", [DONE_HOURS])).rows[0].n;
      return { queued: open.find((r) => r.status === 'queued')?.n ?? 0, running: open.find((r) => r.status === 'running')?.n ?? 0, needs_hand: open.find((r) => r.status === 'needs_hand')?.n ?? 0, done };
    },
    async get(id) {
      if (typeof id !== 'string' || !UUID.test(id)) return null;
      const r = (await pool.query('SELECT * FROM job WHERE id = $1', [id])).rows[0];
      return r ? view(r, { full: true }) : null;
    },
  };
}
