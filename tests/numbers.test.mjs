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
  it('بيمسك الأشكال الغريبة: hex وأس وعدد عشري بلا صفر وBigInt', () => {
    expect(vals('const a = 0xFF;')).toEqual(['0xFF']);
    expect(vals('const b = 1e6 + 5e3;')).toEqual(['1e6', '5e3']);
    expect(vals('const c = x * .5;')).toEqual(['.5']);
    expect(vals('const d = 30n;')).toEqual(['30n']);
  });
  it('تعليق عادي (مثل «مرّة وحدة») ما بيخبّي رقم؛ لازم «تقني:» أو «وحدة:» مع سبب', () => {
    expect(vals('// مرّة وحدة\nconst x = 777;')).toEqual(['777']);
    expect(vals('const x = 777; // تقني')).toEqual(['777']);
    expect(vals('const y = 5; // تقني: سبب\nconst x = 777;')).toEqual(['777']);
    expect(vals('// وحدة: ثواني\nconst x = 777;')).toEqual([]);
  });
  it('regex بعد return ما بيخرّب الفحص اللي بعده', () => {
    expect(vals('function f(x) { return /"/.test(x) ? 77 : 1; }\nconst y = 88;')).toEqual(['77', '88']);
  });
  it('أكواد HTTP مسموحة بمكانها بس، مش أي رقم على سطر فيه status', () => {
    expect(vals("return send(res, db === 'down' ? 503 : 200, h);")).toEqual([]);
    expect(vals('if (e.status === 429) go();')).toEqual([]);
    expect(vals('if (status > 300) x = 4000 + 250;')).toEqual(['300', '4000', '250']);
  });
  it('بيمسك الأرقام جوّا نصوص SQL', () => {
    expect(vals("q('SELECT pg_advisory_lock(7710001)')")).toEqual(['SQL:7710001']);
    expect(vals("q(\"x < now() - interval '5 minute'\")")).toEqual(['SQL:5']);
    expect(vals("q('SELECT 1 FROM t LIMIT 1')")).toEqual([]);
  });
  it('بيفحص القيم جوّا ${} بالقالب', () => {
    expect(vals('const s = `a ${n * 365} b`;')).toEqual(['365']);
  });
});
