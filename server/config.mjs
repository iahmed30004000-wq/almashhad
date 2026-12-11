// إعدادات الخادم من المتغيّرات البيئية. أسماء بس بالمستودع؛ القيم السرّية بتجي من كولوفاي (ما بتنكتب بأي ملف).
const num = (v, d, min, max) => {
  if (v === undefined || v === '') return d;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`قيمة غير صالحة: ${v} (المسموح ${min} إلى ${max})`);
  return n;
};

/** يرجّع null لو الخادم شغّال بدون دخول (تطوير/فحص)، أو الإعدادات الكاملة. بالإنتاج بدون إعدادات = ما يشتغل. */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const allowOpen = env.ALLOW_OPEN === '1';
  const databaseUrl = env.DATABASE_URL ?? '';
  const authSecret = env.AUTH_SECRET ?? '';
  if (!databaseUrl && !authSecret) {
    if (production && !allowOpen) throw new Error('الإنتاج بدون DATABASE_URL وAUTH_SECRET ما بيشتغل (للتجربة المفتوحة: ALLOW_OPEN=1)');
    return null;
  }
  if (!databaseUrl) throw new Error('DATABASE_URL ناقص');
  if (authSecret.length < 32) throw new Error('AUTH_SECRET لازم 32 حرف على الأقل');
  return {
    databaseUrl,
    authSecret,
    sessionDays: num(env.SESSION_DAYS, 30, 1, 365),
    bcryptCost: num(env.BCRYPT_COST, 12, 4, 15),
    loginMaxFailsPerIp: num(env.LOGIN_MAX_FAILS_PER_IP, 8, 1, 1000),
    loginMaxFailsPerEmail: num(env.LOGIN_MAX_FAILS_PER_EMAIL, 50, 1, 10000),
    loginWindowMinutes: num(env.LOGIN_WINDOW_MINUTES, 15, 1, 1440),
    secureCookie: env.COOKIE_SECURE ? env.COOKIE_SECURE !== '0' : production,
    trustProxy: env.TRUST_PROXY === '1',
  };
}
