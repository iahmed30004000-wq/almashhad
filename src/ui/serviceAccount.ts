// ملف مفتاح حساب خدمة جوجل (JSON): بنتأكد منه بالمتصفح قبل الرفع وبنقص منه بس اللي بنحتاجه (بيضل تحت حد حجم الطلب).
// المفتاح نفسه ما بيظهر بالشاشة أبداً؛ الإيميل بس.
export type ServiceAccountResult = { ok: true; value: string; email: string } | { ok: false; reason: 'too_big' | 'value_too_big' | 'not_json' | 'not_service_account' };

const VALUE_MAX = 3500; // تقني: نفس حد الخادم لقيمة المفتاح (server/vault.mjs)
export const FILE_MAX = 20000; // تقني: ملف حساب الخدمة العادي ~2.4KB؛ فوق هالحد مش ملف مفتاح
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PEM_START = '-----BEGIN ' + 'PRIVATE KEY-----';

export function parseServiceAccount(text: string): ServiceAccountResult {
  if (text.length > FILE_MAX) return { ok: false, reason: 'too_big' };
  let j: unknown;
  try {
    j = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { ok: false, reason: 'not_json' };
  }
  const o = j as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.type !== 'service_account' || typeof o.client_email !== 'string' || !EMAIL.test(o.client_email) || typeof o.private_key !== 'string' || !o.private_key.startsWith(PEM_START)) return { ok: false, reason: 'not_service_account' };
  const value = JSON.stringify({ type: o.type, client_email: o.client_email, private_key: o.private_key });
  if (value.length > VALUE_MAX) return { ok: false, reason: 'value_too_big' };
  return { ok: true, email: o.client_email, value };
}
