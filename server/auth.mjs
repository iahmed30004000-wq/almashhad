// الدخول: إيميل + كلمة سر (bcrypt) + كوكي جلسة موقّعة (jose HS256) — نفس طريقة الميديا باير.
// الكوكي بتتحقق من الجدول كل مرة (session_ver)، فتغيير كلمة السر بيطلّع كل الجلسات.
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { Buffer } from 'node:buffer';
import { recordEvent } from './events.mjs';

const COOKIE_NAME = 'mashhad_session';
const MS_PER_MINUTE = 60_000; // وحدة: ميلي ثانية بالدقيقة
const SECONDS_PER_DAY = 86_400; // وحدة: ثواني باليوم
const MAX_EMAIL = 254; // تقني: أقصى طول إيميل (RFC 5321)
// تقني: bcrypt بيقصّ بعد 72 بايت
const MAX_PASSWORD_BYTES = 72;
const MAX_TRACKED = 5000; // تقني: حجم ذاكرة المحدّد قبل التنظيف
const MAX_INFLIGHT = 2; // مقارنات bcrypt المتزامنة (بتاكل المعالج على نفس حلقة الخادم)

export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();

/** محدّد محاولات فاشلة بالذاكرة: نافذة زمنية، وبينضّف حاله. */
function createLimiter(now) {
  const hits = new Map();
  const prune = (key, t, windowMs) => {
    const arr = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (arr.length) hits.set(key, arr);
    else hits.delete(key);
    return arr;
  };
  return {
    count: (key, windowMs) => prune(key, now(), windowMs).length,
    add: (key, windowMs) => {
      const arr = prune(key, now(), windowMs);
      arr.push(now());
      hits.set(key, arr);
      if (hits.size > MAX_TRACKED) for (const k of hits.keys()) prune(k, now(), windowMs);
    },
    clear: (key) => hits.delete(key),
  };
}

export function createAuth({ pool, config, settings, now = () => Date.now() }) {
  const key = new TextEncoder().encode(config.authSecret);
  // تجزئة وهمية بنفس تكلفة الحقيقية: لما الإيميل مش موجود نقارن عليها حتى ما يبيّن الوقت مين عنده حساب.
  const dummyHash = bcrypt.hashSync('dummy-password', config.bcryptCost);
  const SESSION_COOKIE = config.secureCookie ? `__Host-${COOKIE_NAME}` : COOKIE_NAME;
  let inflight = 0;
  const byIp = createLimiter(now);
  const byEmail = createLimiter(now);

  async function sign(user, days) {
    return new SignJWT({ ver: user.session_ver })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${days}d`)
      .sign(key);
  }

  async function readToken(token) {
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
      if (typeof payload.sub !== 'string' || typeof payload.ver !== 'number') return null;
      return { id: payload.sub, ver: payload.ver };
    } catch {
      return null;
    }
  }

  const cookieOf = (header) => {
    for (const part of String(header ?? '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return part.slice(i + 1).trim();
    }
    return '';
  };

  const attrs = () => `Path=/; HttpOnly; SameSite=Lax${config.secureCookie ? '; Secure' : ''}`;

  return {
    /** يرجّع { ok:true, cookie, user } أو { ok:false, status, reason } — السبب بيبقى عام ما بيكشف إيميل. */
    async login(email, password, ip) {
      const e = normalizeEmail(email);
      const shaped = typeof email === 'string' && e !== '' && e.length <= MAX_EMAIL && typeof password === 'string' && password !== '' && Buffer.byteLength(password) <= MAX_PASSWORD_BYTES;
      if (!shaped) return { ok: false, status: 401, reason: 'bad' };
      // الحدود من جدول الإعدادات (أحمد بيغيّرها بدون نشر)
      const [maxIp, maxEmail, windowMin, days] = await Promise.all(['auth.maxFailsPerIp', 'auth.maxFailsPerEmail', 'auth.windowMinutes', 'auth.sessionDays'].map((k) => settings.get(k)));
      const windowMs = windowMin * MS_PER_MINUTE;
      const ipBlocked = byIp.count(ip, windowMs) >= maxIp;
      // حد الإيميل بيوقف بس العناوين اللي عندها فشل بنفس النافذة؛ هيك ما حدا يقدر يقفل أحمد من عنوانه بتخمين من برّا
      const emailBlocked = byEmail.count(e, windowMs) >= maxEmail && byIp.count(ip, windowMs) > 0;
      if (ipBlocked || emailBlocked || inflight >= MAX_INFLIGHT) return { ok: false, status: 429, reason: 'throttled' };
      // نحجز المحاولة قبل المقارنة: موجة طلبات متوازية ما بتفلت من الحد. بتنمسح لو نجح الدخول.
      byIp.add(ip, windowMs);
      byEmail.add(e, windowMs);
      inflight++;
      let row;
      let match;
      try {
        row = (await pool.query('SELECT id, email, password_hash, session_ver, active FROM users WHERE email = $1', [e])).rows[0];
        match = await bcrypt.compare(password, row?.password_hash ?? dummyHash).catch(() => false);
      } finally {
        inflight--;
      }
      if (!match || !row?.active) return { ok: false, status: 401, reason: 'bad' };
      byIp.clear(ip);
      byEmail.clear(e);
      return { ok: true, user: { id: row.id, email: row.email }, cookie: `${SESSION_COOKIE}=${await sign(row, days)}; ${attrs()}; Max-Age=${days * SECONDS_PER_DAY}` };
    },
    /** خروج: بيمسح الكوكي وبيبطّل كل الجلسات (المالك واحد) حتى لو الكوكي انسرقت. */
    async logout(cookieHeader) {
      const s = await readToken(cookieOf(cookieHeader));
      if (!s) return;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query('UPDATE users SET session_ver = session_ver + 1 WHERE id = $1 AND session_ver = $2 RETURNING email', [s.id, s.ver]);
        if (r.rowCount) await recordEvent(client, { actor: r.rows[0].email, verb: 'session.logout', entity: 'user', entityId: s.id });
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    clearCookie: () => `${SESSION_COOKIE}=; ${attrs()}; Max-Age=0`,
    /** الجلسة الصالحة من ترويسة cookie، أو null. fast=true: توقيع بس بدون قاعدة (للملفات الثابتة). */
    async session(cookieHeader, { fast = false } = {}) {
      const s = await readToken(cookieOf(cookieHeader));
      if (!s) return null;
      if (fast) return { id: s.id };
      const row = (await pool.query('SELECT id, email, session_ver, active FROM users WHERE id = $1', [s.id]).catch(() => ({ rows: [] }))).rows[0];
      if (!row || !row.active || row.session_ver !== s.ver) return null;
      return { id: row.id, email: row.email };
    },
    /** إنشاء أو تغيير كلمة سر المالك (من سطر الأوامر). تغيير كلمة السر بيرفع session_ver فتنقفل كل الجلسات. */
    async setOwner(email, password) {
      const e = normalizeEmail(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error('الإيميل مش صحيح');
      // تقني: 12 حرف حد أدنى لكلمة السر
      if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > MAX_PASSWORD_BYTES) throw new Error('كلمة السر لازم تكون من 12 حرف لحد 72 بايت');
      const other = await pool.query('SELECT 1 FROM users WHERE email <> $1 LIMIT 1', [e]);
      if (other.rowCount) throw new Error('المرحلة 3: مستخدم واحد بس (أحمد). مستخدم ثاني ما بينضاف هون');
      const hash = await bcrypt.hash(password, config.bcryptCost);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query(
          `INSERT INTO users (email, password_hash) VALUES ($1, $2)
           ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, session_ver = users.session_ver + 1, active = true
           RETURNING id, (xmax = 0) AS created`,
          [e, hash],
        );
        await recordEvent(client, { actor: 'cli', verb: r.rows[0].created ? 'owner.create' : 'owner.password', entity: 'user', entityId: r.rows[0].id, summary: '' });
        await client.query('COMMIT');
        return r.rows[0];
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }

    },
  };
}
