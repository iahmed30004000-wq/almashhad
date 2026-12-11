// فحص «ما في رقم تجاري بالكود» لازم يمسك الرقم الخام ويسمح بالمعلَّم والنصوص والتعليقات.
import { describe, expect, it } from 'vitest';
import { findings } from '../scripts/check-numbers.mjs';

const vals = (src) => findings(src).map((f) => f.value);

describe('check-numbers', () => {
  it('بيمسك رقم تجاري خام', () => {
    expect(vals('const bank = 40;')).toEqual(['40']);
    expect(vals('if (days > 14) stop();')).toEqual(['14']);
    expect(vals('const f = 1.16 * cost;')).toEqual(['1.16']);
    expect(vals('const big = 10_000;')).toEqual(['10_000']);
  });
  it('بيسمح بـ 0 1 2 10 وأكواد HTTP على سطر الرد', () => {
    expect(vals('const a = [0, 1, 2]; parseInt(x, 10);')).toEqual([]);
    expect(vals("return send(res, 404, {}, 'x');")).toEqual([]);
    expect(vals('const y = 404;')).toEqual(['404']);
  });
  it('بيسمح بالمعلَّم «تقني» أو «وحدة» على نفس السطر أو اللي قبله', () => {
    expect(vals('const n = 4096; // تقني: حد الجسم')).toEqual([]);
    expect(vals('// وحدة: ثواني\nconst s = 3600;')).toEqual([]);
    expect(vals('// تعليق عادي\nconst s = 3600;')).toEqual(['3600']);
  });
  it('ما بيعدّ أرقام النصوص والتعليقات والـregex والأسماء', () => {
    expect(vals("const t = 'عمر 99 سنة'; // و77\n/* 55 */ const q = `قالب 88`;")).toEqual([]);
    expect(vals('const r = /^\\d{3,40}$/; const v2 = x1 + y_2;')).toEqual([]);
  });
  it('بيفحص القيم جوّا ${} بالقالب', () => {
    expect(vals('const s = `a ${n * 365} b`;')).toEqual(['365']);
  });
});
