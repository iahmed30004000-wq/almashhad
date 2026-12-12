// خزنة المفاتيح: كل مفتاح بيتشفّر (AES-256-GCM) قبل ما ينكتب بالقاعدة، ومفتاح التشفير مشتق من AUTH_SECRET.
// القيمة ما بترجع للمتصفح أبداً (بس «موجود/ناقص»)، إلا الإعدادات العادية اللي مش سر (مثل العنوان).
// ملاحظة: تغيير AUTH_SECRET بيخلّي المفاتيح المخزّنة ما تنفتح؛ بتنحط من جديد من الشاشة.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { recordEvent } from './events.mjs';

const IV_BYTES = 12; // تقني: طول IV لـGCM
const TAG_BYTES = 16; // تقني: طول وسم المصادقة
const KEY_BYTES = 32; // تقني: AES-256
const MIN_SECRET = 32; // تقني: نفس حد AUTH_SECRET
const MAX_VALUE = 3500; // تقني: أقصى طول قيمة (حد جسم الطلب 4096 بايت)

const isHttps = (v) => {
  try {
    const u = new URL(v);
    const h = u.hostname.toLowerCase();
    return u.protocol === 'https:' && !u.username && !u.password && h.includes('.') && !/^[\d.]+$/.test(h) && !h.includes(':') && !h.endsWith('.local') && !h.endsWith('.internal') && u.pathname === '/' && !u.search && !u.hash;
  } catch {
    return false;
  }
};

/** قائمة المفاتيح المسموحة: secret=false يعني القيمة بتنعرض لأحمد (مش سر). validate بترجّع رسالة خطأ أو null. */
export const VAULT_KEYS = {
  'google.serviceAccount': {
    secret: true,
    validate(v) {
      let j;
      try {
        j = JSON.parse(v);
      } catch {
        return 'not_json';
      }
      if (j?.type !== 'service_account' || typeof j.client_email !== 'string' || !new RegExp('^-----BEGIN ' + 'PRIVATE KEY-----').test(String(j.private_key ?? ''))) return 'not_service_account';
      return null;
    },
  },
  'mediabuyer.baseUrl': { secret: false, validate: (v) => (isHttps(v) ? null : 'bad_url') },
  'mediabuyer.token': { secret: true, validate: (v) => (/^\S{16,512}$/.test(v) ? null : 'bad_token') },
};

export function createVault({ pool, secret }) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET) throw new Error('vault: AUTH_SECRET قصير');
  const key = Buffer.from(hkdfSync('sha256', secret, 'mashhad-vault', 'v1', KEY_BYTES));
  const seal = (name, plain) => {
    const iv = randomBytes(IV_BYTES);
    const c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(name));
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
  };
  const open = (name, blob) => {
    const b = Buffer.from(blob, 'base64');
    const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, IV_BYTES));
    d.setAAD(Buffer.from(name));
    d.setAuthTag(b.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    return Buffer.concat([d.update(b.subarray(IV_BYTES + TAG_BYTES)), d.final()]).toString('utf8');
  };

  return {
    /** للاستعمال الداخلي بس (الموصّلات). بيرجّع null لو ما في مفتاح أو ما انفتح. */
    async get(name) {
      if (!VAULT_KEYS[name]) return null;
      const r = (await pool.query('SELECT ciphertext FROM vault WHERE name = $1', [name])).rows[0];
      if (!r) return null;
      try {
        return open(name, r.ciphertext);
      } catch {
        return null;
      }
    },
    /** للشاشة: كل مفتاح مسموح وحالته. القيمة بتطلع بس لغير الأسرار. */
    async list() {
      const rows = (await pool.query('SELECT name, ciphertext, updated_by, updated_at FROM vault')).rows;
      const by = new Map(rows.map((r) => [r.name, r]));
      return Object.entries(VAULT_KEYS).map(([name, def]) => {
        const r = by.get(name);
        let value;
        if (r && !def.secret) {
          try {
            value = open(name, r.ciphertext);
          } catch {
            value = undefined;
          }
        }
        return { name, secret: def.secret, set: Boolean(r), updatedBy: r?.updated_by ?? null, updatedAt: r?.updated_at ?? null, ...(value === undefined ? {} : { value }) };
      });
    },
    async set(name, value, actor) {
      const def = VAULT_KEYS[name];
      if (!def) return { status: 404, body: { error: 'unknown_key' } };
      const v = typeof value === 'string' ? value.trim() : '';
      if (!v || v.length > MAX_VALUE) return { status: 422, body: { error: 'bad_value' } };
      const bad = def.validate(v);
      if (bad) return { status: 422, body: { error: bad } };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO vault (name, ciphertext, updated_by) VALUES ($1, $2, $3) ON CONFLICT (name) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, updated_by = EXCLUDED.updated_by, updated_at = now()', [name, seal(name, v), actor]);
        await recordEvent(client, { actor, verb: 'vault.set', entity: 'vault', entityId: name, summary: name }); // الاسم بس، ما بنسجّل القيمة
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      return { status: 200, body: { ok: true } };
    },
    async remove(name, actor) {
      if (!VAULT_KEYS[name]) return { status: 404, body: { error: 'unknown_key' } };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query('DELETE FROM vault WHERE name = $1', [name]);
        if (r.rowCount) await recordEvent(client, { actor, verb: 'vault.remove', entity: 'vault', entityId: name, summary: name });
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      return { status: 200, body: { ok: true } };
    },
  };
}
