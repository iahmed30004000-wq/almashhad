// كل إعداد خادم لازم إله اسم بالعربي بـ ar.ts (غير هيك بيظهر المفتاح الخام للمستخدم)
import { describe, expect, it } from 'vitest';
import { DEFS } from '../server/settings.mjs';
import { T } from '../src/i18n/ar';

describe('أسماء إعدادات الخادم', () => {
  it('كل مفتاح بـ DEFS إله تسمية بـ ar.ts', () => {
    for (const d of DEFS) expect(T.server.labels[d.key], d.key).toBeTruthy();
  });
});
