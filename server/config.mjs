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
  // تقني: طول سر التوقيع الأدنى
  if (authSecret.length < 32) throw new Error('AUTH_SECRET لازم 32 حرف على الأقل');
  return {
    databaseUrl,
    authSecret,
    // مدة الجلسة وحدود محاولات الدخول انتقلت لجدول الإعدادات (server/settings.mjs)
    // تقني: حدود تكلفة bcrypt (الافتراضي 12)
    bcryptCost: num(env.BCRYPT_COST, 12, 4, 15),
    secureCookie: env.COOKIE_SECURE ? env.COOKIE_SECURE !== '0' : production,
    trustProxy: env.TRUST_PROXY === '1',
  };
}
