// توكنات النظام: توكن لكل وكيل بصلاحيات ضيّقة (scopes). نخزّن بصمة SHA-256 بس؛ التوكن بينعرض مرّة وحدة.
import { createHash, randomBytes } from 'node:crypto';
import { recordEvent } from './events.mjs';

export const SCOPES = ['settings:read', 'settings:write', 'events:read', 'catalog:read', 'catalog:write', 'links:read', 'links:write', 'jobs:put', 'pieces:read', 'jobs:hermes', 'jobs:claude', 'ready:read'];
const PREFIX = 'msh_';
const SHORT_ID = 8; // تقني: طول بداية المعرّف بالاسم بالسجل
const MAX_ACTIVE = 50; // تقني: سقف التوكنات الفعّالة
const MAX_BAD_PER_WINDOW = 20; // تقني: محاولات توكن غلط لكل عنوان بالنافذة
const BAD_WINDOW_MS = 60_000; // تقني: نافذة العدّ (دقيقة)
const RESERVED = new Set(['cli', 'owner', 'session', 'test']);
const TOUCH_MS = 60_000; // تقني: كل قد إيش بنحدّث آخر استعمال للتوكن
const NAME_RE = /^[a-z0-9][a-z0-9._-]{1,39}$/i;
const hashOf = (t) => createHash('sha256').update(t).digest('hex');

export function createTokens({ pool }) {
  const bad = new Map(); // عنوان ← أوقات المحاولات الغلط
  const touched = new Map(); // آخر مرّة كتبنا last_used_at لكل توكن (بالذاكرة): كتابة وحدة بالدقيقة بدل كل طلب
  return {
    async create({ name, scopes }, actor) {
      if (typeof name !== 'string' || !NAME_RE.test(name) || RESERVED.has(name.toLowerCase())) throw Object.assign(new Error('bad_name'), { status: 422 });
      if (!Array.isArray(scopes) || !scopes.length || !scopes.every((s) => SCOPES.includes(s))) throw Object.assign(new Error('bad_scopes'), { status: 422 });
      const uniq = [...new Set(scopes)];
      if (Number((await pool.query('SELECT count(*) FROM api_tokens WHERE active')).rows[0].count) >= MAX_ACTIVE) throw Object.assign(new Error('too_many'), { status: 409 });
      // تقني: بايتات عشوائية للتوكن (256 بت)
      const token = PREFIX + randomBytes(32).toString('base64url');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query('INSERT INTO api_tokens (name, token_hash, scopes) VALUES ($1, $2, $3) RETURNING id', [name, hashOf(token), uniq]);
        await recordEvent(client, { actor, verb: 'token.create', entity: 'token', entityId: r.rows[0].id, summary: `${name}: ${uniq.join(',')}` });
        await client.query('COMMIT');
        return { id: r.rows[0].id, name, scopes: uniq, token };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        if (e.code === '23505') throw Object.assign(new Error('name_taken'), { status: 409 });
        throw e;
      } finally {
        client.release();
      }
    },
    async list() {
      return (await pool.query('SELECT id, name, scopes, active, created_at AS "createdAt", last_used_at AS "lastUsedAt" FROM api_tokens ORDER BY created_at')).rows;
    },
    async revoke(id, actor) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id))) throw Object.assign(new Error('not_found'), { status: 404 });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query('UPDATE api_tokens SET active = false WHERE id = $1 AND active RETURNING name', [id]);
        if (!r.rowCount) throw Object.assign(new Error('not_found'), { status: 404 });
        await recordEvent(client, { actor, verb: 'token.revoke', entity: 'token', entityId: id, summary: r.rows[0].name });
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    /** من ترويسة Authorization: Bearer … → { kind:'token', name, scopes } أو null. ip: لحد المحاولات الغلط (بيرمي 429). */
    async verify(authorization, ip = 'unknown') {
      const t = Date.now();
      const recent = (bad.get(ip) ?? []).filter((x) => t - x < BAD_WINDOW_MS);
      if (recent.length >= MAX_BAD_PER_WINDOW) throw Object.assign(new Error('throttled'), { status: 429 });
      const miss = () => {
        recent.push(t);
        bad.set(ip, recent);
        return null;
      };
      const m = /^Bearer (msh_[A-Za-z0-9_-]{20,100})$/.exec(String(authorization ?? ''));
      if (!m) return miss();
      const r = (await pool.query('SELECT id, name, scopes FROM api_tokens WHERE token_hash = $1 AND active', [hashOf(m[1])])).rows[0];
      if (!r) return miss();
      if (Date.now() - (touched.get(r.id) ?? 0) > TOUCH_MS) {
        touched.set(r.id, Date.now());
        pool.query('UPDATE api_tokens SET last_used_at = now() WHERE id = $1', [r.id]).catch(() => {});
      }
      return { kind: 'token', name: `token:${r.name}#${r.id.slice(0, SHORT_ID)}`, scopes: r.scopes }; // الاسم + بداية المعرّف: ما يلتبس لو انعاد استعمال الاسم بعد إلغاء
    },
  };
}
