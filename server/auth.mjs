// الدخول: إيميل + كلمة سر (bcrypt) + كوكي جلسة موقّعة (jose HS256) — نفس طريقة الميديا باير.
// الكوكي بتتحقق من الجدول كل مرة (session_ver)، فتغيير كلمة السر بيطلّع كل الجلسات.
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE = 'mashhad_session';
// تجزئة وهمية: لما الإيميل مش موجود نقارن عليها حتى ما يبيّن الوقت مين عنده حساب.
const DUMMY_HASH = '$2b$12$K/pqNK0paJJo2tlaIxsKpeMuErFKyigE2AP2mQU1Fw.B2MpvShaHi';

export const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();

/** محدّد محاولات فاشلة بالذاكرة: نافذة زمنية، وبينضّف حاله. */
function createLimiter(windowMs, now) {
  const hits = new Map();
  const prune = (key, t) => {
    const arr = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (arr.length) hits.set(key, arr);
    else hits.delete(key);
    return arr;
  };
  return {
    count: (key) => prune(key, now()).length,
    add: (key) => {
      const arr = prune(key, now());
      arr.push(now());
      hits.set(key, arr);
      if (hits.size > 5000) for (const k of hits.keys()) prune(k, now());
    },
    clear: (key) => hits.delete(key),
  };
}

export function createAuth({ pool, config, now = () => Date.now() }) {
  const key = new TextEncoder().encode(config.authSecret);
  const windowMs = config.loginWindowMinutes * 60_000;
  const byIp = createLimiter(windowMs, now);
  const byEmail = createLimiter(windowMs, now);
  const maxAge = config.sessionDays * 86400;

  async function sign(user) {
    return new SignJWT({ ver: user.session_ver })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(`${config.sessionDays}d`)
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
      if (byIp.count(ip) >= config.loginMaxFailsPerIp || byEmail.count(e) >= config.loginMaxFailsPerEmail) return { ok: false, status: 429, reason: 'throttled' };
      const row = typeof password === 'string' && password.length <= 200 && e ? (await pool.query('SELECT id, email, password_hash, session_ver, active FROM users WHERE email = $1', [e])).rows[0] : undefined;
      const match = await bcrypt.compare(typeof password === 'string' ? password.slice(0, 200) : '', row?.password_hash ?? DUMMY_HASH).catch(() => false);
      if (!match || !row?.active) {
        byIp.add(ip);
        byEmail.add(e);
        return { ok: false, status: 401, reason: 'bad' };
      }
      byIp.clear(ip);
      byEmail.clear(e);
      return { ok: true, user: { id: row.id, email: row.email }, cookie: `${SESSION_COOKIE}=${await sign(row)}; ${attrs()}; Max-Age=${maxAge}` };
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
      if (typeof password !== 'string' || password.length < 12 || password.length > 200) throw new Error('كلمة السر لازم تكون 12 حرف على الأقل');
      const other = await pool.query('SELECT 1 FROM users WHERE email <> $1 LIMIT 1', [e]);
      if (other.rowCount) throw new Error('المرحلة 3: مستخدم واحد بس (أحمد). مستخدم ثاني ما بينضاف هون');
      const hash = await bcrypt.hash(password, config.bcryptCost);
      const r = await pool.query(
        `INSERT INTO users (email, password_hash) VALUES ($1, $2)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, session_ver = users.session_ver + 1, active = true
         RETURNING id, (xmax = 0) AS created`,
        [e, hash],
      );
      return r.rows[0];
    },
  };
}
