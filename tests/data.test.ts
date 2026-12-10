import { describe, expect, it } from 'vitest';
import { generateDemoData } from '../src/data/demoGen';
import { buildWorld, DEMO } from '../src/data/model';
import { DATA_VERSION, validateData, type DemoData } from '../src/data/shape';
import { CATALOG } from '../src/settings/catalog';

const ids = { products: [CATALOG.general.id, ...CATALOG.products.map((p) => p.id)], libraries: CATALOG.libraries.map((l) => l.id) };
const clone = (): DemoData => JSON.parse(JSON.stringify(DEMO)) as DemoData;

describe('ملف البيانات demo.json', () => {
  it('سليم حسب الشكل المكتوب', () => {
    expect(validateData(DEMO, ids)).toEqual([]);
    expect(DEMO.version).toBe(DATA_VERSION);
  });

  it('مطابق للمولّد: لو تغيّرت الكتالوج أو المولّد لازم تعيد npm run data:gen', () => {
    expect(JSON.parse(JSON.stringify(generateDemoData()))).toEqual(DEMO);
  });

  it('كل منتج بالكتالوج إله بيانات، ومسارات بالمنتجات غير «عام»', () => {
    for (const p of DEMO.products) if (p.id !== CATALOG.general.id) expect(p.paths.length).toBe(2);
    expect(DEMO.products.find((p) => p.id === CATALOG.general.id)?.paths).toEqual([]);
  });

  it('العالم يتبني من الملف حرفياً: الأسماء والحالات والروابط والمسارات', () => {
    const w = buildWorld();
    const p = DEMO.products[1];
    const region = w.products[1].regions[0];
    expect(region.items.map((i) => i.name)).toEqual(p.libraries[0].items.map((i) => i.name));
    expect(region.items.map((i) => i.ties)).toEqual(p.libraries[0].items.map((i) => i.ties));
    expect(w.products[1].paths.map((x) => x.name)).toEqual(p.paths.map((x) => x.name));
    const step = p.paths[0].steps[0];
    const reg = w.products[1].regions[w.products[1].paths[0].steps[0].region];
    expect(reg.lib).toBe(step.library);
  });

  it('المدقّق بيمسك الأخطاء بالعربي', () => {
    const bad = clone();
    bad.products[1].libraries[0].items[0].state = 'weird' as never;
    bad.products[1].libraries[0].items[1].rank = 0;
    bad.products[1].libraries[0].items[2].ties = [2];
    bad.products[1].libraries[0].items[3].usedBy = ['nope'];
    bad.products[1].paths[0].steps[0].item = 99999;
    bad.products.pop();
    const e = validateData(bad, ids).join('\n');
    expect(e).toContain('حالة غلط');
    expect(e).toContain('rank لازم');
    expect(e).toContain('ties');
    expect(e).toContain('usedBy');
    expect(e).toContain('قطعة غير موجودة');
    expect(e).toContain('منتج ناقص');
    expect(validateData(null, ids).length).toBeGreaterThan(0);
  });

  it('buildWorld بيرفض بيانات غلط بدل ما يرسم شي مكسور', () => {
    const bad = clone();
    bad.products[2].libraries[0].items[0].uses = -1;
    expect(() => buildWorld(bad)).toThrow(/ملف البيانات غلط/);
  });
});

describe('المدقّق مع مدخلات مكسورة', () => {
  it('بيرجّع أخطاء بالعربي ولا بيرمي استثناء', () => {
    const weird = [
      { version: 1, layoutSeed: 1, products: [null] },
      { version: 1, layoutSeed: 1, products: [{ id: 'general', libraries: 5, paths: null }] },
      { version: 1, layoutSeed: 1, products: [{ id: 'general', libraries: [null, { id: 'hooks' }], paths: [null, { id: 'x', steps: [null] }] }] },
      { version: 1, layoutSeed: 1, products: [{ id: 'general', libraries: [{ id: 'hooks', items: [null, 3] }], paths: [] }] },
    ];
    for (const w of weird) {
      let e: string[] = [];
      expect(() => (e = validateData(w, ids))).not.toThrow();
      expect(e.length).toBeGreaterThan(0);
    }
  });
});
