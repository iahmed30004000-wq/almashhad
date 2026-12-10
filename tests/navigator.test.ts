import { describe, expect, it } from 'vitest';
import { DepthNavigator } from '../src/scene/navigator';

const run = (n: DepthNavigator, sec: number) => {
  for (let t = 0; t < sec; t += 1 / 60) n.update(1 / 60);
};

describe('navigator', () => {
  it('الدخول يوصل المستوى التالي ويحفظ المسار', () => {
    const n = new DepthNavigator();
    expect(n.enter(3)).toBe(true);
    run(n, 4);
    expect(n.D).toBe(1);
    expect(n.path).toEqual([3, null, null]);
    expect(n.settled).toBe(true);
  });
  it('الرجوع بيمسح المسار الأعمق', () => {
    const n = new DepthNavigator();
    n.enter(2);
    run(n, 4);
    n.enter(5);
    run(n, 4);
    expect(n.path).toEqual([2, 5, null]);
    n.exit();
    run(n, 4);
    expect(n.D).toBe(1);
    expect(n.path).toEqual([2, null, null]);
  });
  it('ما بتدخل وإحنا بنص انتقال', () => {
    const n = new DepthNavigator();
    n.enter(1);
    run(n, 0.3);
    expect(n.enter(2)).toBe(false);
  });
  it('القرص بالأصابع: بيختار الابن مرة وحدة وبيستقر على أقرب مستوى', () => {
    const n = new DepthNavigator();
    let calls = 0;
    n.beginGesture();
    for (let i = 0; i < 20; i++) n.dragDepth(0.03, () => (calls++, 4));
    expect(calls).toBe(1);
    expect(n.path[0]).toBe(4);
    n.endGesture();
    run(n, 4);
    expect(n.D).toBe(1);
  });
  it('قرص صغير بيرجع للمستوى الأصلي', () => {
    const n = new DepthNavigator();
    n.beginGesture();
    n.dragDepth(0.12, () => 2);
    n.endGesture();
    run(n, 4);
    expect(n.D).toBe(0);
    expect(n.path[0]).toBeNull();
  });
  it('إنهاء القرص: حدث انتقال واحد فقط، وولا حدث لو رجع لنفس المستوى', () => {
    const n = new DepthNavigator();
    const log: string[] = [];
    n.events.transition = (a, b) => log.push(`t${a}${b}`);
    n.beginGesture();
    for (let i = 0; i < 20; i++) n.dragDepth(0.03, () => 4);
    n.endGesture();
    expect(log).toEqual(['t01']);
    run(n, 4);
    const m = new DepthNavigator();
    const log2: string[] = [];
    m.events.transition = (a, b) => log2.push(`t${a}${b}`);
    m.beginGesture();
    m.dragDepth(0.12, () => 2);
    m.endGesture();
    expect(log2.length).toBeLessThanOrEqual(1);
    for (const e of log2) expect(e[1]).not.toBe(e[2]);
  });
  it('القفز بنص انتقال شغّال ما بيكرر إعلان الانتقال', () => {
    const n = new DepthNavigator();
    const log: string[] = [];
    n.events.transition = (a, b) => log.push(`t${a}${b}`);
    n.enter(0);
    run(n, 0.3);
    n.goTo(1);
    expect(log).toEqual(['t01']);
    run(n, 4);
    n.goTo(0);
    expect(log).toEqual(['t01', 't10']);
  });
  it('الأحداث: بدء الانتقال والاستقرار', () => {
    const n = new DepthNavigator();
    const log: string[] = [];
    n.events.transition = (a, b) => log.push(`t${a}${b}`);
    n.events.settle = (l) => log.push(`s${l}`);
    n.enter(0);
    run(n, 4);
    expect(log).toEqual(['t01', 's1']);
  });
  it('الانتقال متصل وبلا قفزات', () => {
    const n = new DepthNavigator();
    n.enter(0);
    let prev = n.D;
    for (let i = 0; i < 300; i++) {
      n.update(1 / 60);
      expect(Math.abs(n.D - prev)).toBeLessThan(0.04);
      prev = n.D;
    }
  });
});
