import { describe, expect, it } from 'vitest';
import { buildWorld, DEMO, R_PRODUCT, R_UNIVERSE } from '../src/data/model';
import { CATALOG, LIBRARY_IDS, MAX_LIBRARY_KINDS } from '../src/settings/catalog';

const world = buildWorld();

describe('البيانات التجريبية', () => {
  it('ثابتة: نفس البذرة بتعطي نفس العالم', () => {
    const again = buildWorld();
    expect(again.products.map((p) => p.name)).toEqual(world.products.map((p) => p.name));
    expect(again.products[1].regions[0].items[0]).toEqual(world.products[1].regions[0].items[0]);
    expect(buildWorld(DEMO, 7).products[1].regions[0].items[0].pos).not.toEqual(world.products[1].regions[0].items[0].pos);
  });

  it('المشاهير محذوفة بالكامل: لا مكتبة ولا منطقة ولا قطعة', () => {
    const banned = /celeb|influenc|مشاهير|مشهور|انفلوانسر/i;
    expect(CATALOG.libraries.some((l) => banned.test(l.id) || banned.test(l.name) || banned.test(l.prefix))).toBe(false);
    for (const p of world.products) {
      expect(p.regions.some((r) => banned.test(r.lib) || banned.test(r.name))).toBe(false);
      for (const r of p.regions) for (const it of r.items) expect(banned.test(it.name) || banned.test(it.lib)).toBe(false);
    }
  });

  it('البنية: كون ← منتج (+ عام) ← مكتبة ← قطعة', () => {
    expect(world.products[0].isGeneral).toBe(true);
    expect(world.products[0].name).toBe('عام');
    expect(world.products.length).toBe(CATALOG.products.length + 1);
    for (const p of world.products) {
      expect(p.regions.length).toBeGreaterThan(0);
      for (const [ri, r] of p.regions.entries()) {
        expect(r.index).toBe(ri);
        expect(LIBRARY_IDS).toContain(r.lib);
        expect(r.items.length).toBeGreaterThan(0);
        for (const [ii, it] of r.items.entries()) {
          expect(it.productIndex).toBe(p.index);
          expect(it.regionIndex).toBe(ri);
          expect(it.lib).toBe(r.lib);
          expect(it.ties.every((t) => t !== ii && t >= 0 && t < r.items.length)).toBe(true);
        }
      }
    }
  });

  it('عنقود «عام» ما فيه تركيبات (هي للمنتجات)، وقطعه ممكن تنربط بمنتجات', () => {
    const general = world.products[0];
    expect(general.regions.some((r) => r.lib === 'combos')).toBe(false);
    const used = general.regions.flatMap((r) => r.items).filter((i) => i.usedBy.length > 0);
    expect(used.length).toBeGreaterThan(0);
    for (const it of used) for (const pi of it.usedBy) expect(world.products[pi]?.isGeneral).toBe(false);
  });

  it('كل منتج إلو مسار رابح ومسار تجريبي، وكل خطوة بتشير لقطعة موجودة', () => {
    for (const p of world.products.filter((x) => !x.isGeneral)) {
      expect(p.paths.some((x) => x.win)).toBe(true);
      expect(p.paths.some((x) => !x.win)).toBe(true);
      for (const path of p.paths) {
        expect(path.steps.length).toBeGreaterThanOrEqual(3);
        for (const s of path.steps) expect(p.regions[s.region]?.items[s.item]).toBeDefined();
      }
    }
  });

  it('كل شي داخل حدود مستواه', () => {
    for (const p of world.products) {
      expect(Math.hypot(...p.pos) + p.radius).toBeLessThan(R_UNIVERSE * 1.6);
      for (const r of p.regions) {
        expect(Math.hypot(...r.pos) + r.radius).toBeLessThan(R_PRODUCT * 1.9);
        for (const it of r.items) expect(Number.isFinite(it.pos[0] + it.pos[1] + it.pos[2])).toBe(true);
      }
    }
  });

  it('عدد أنواع المكتبات ضمن حد الشيدر', () => {
    expect(LIBRARY_IDS.length).toBeLessThanOrEqual(MAX_LIBRARY_KINDS);
    expect(new Set(LIBRARY_IDS).size).toBe(LIBRARY_IDS.length);
  });
});
