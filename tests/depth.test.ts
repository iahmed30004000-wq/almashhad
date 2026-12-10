import { describe, expect, it } from 'vitest';
import { camDistance, layerTransforms, levelAlpha, type Segment } from '../src/scene/depth';

const segs: Segment[] = [
  { focus: [4, -2, 1], zoom: 5 },
  { focus: [-3, 1, 2], zoom: 4 },
  { focus: [1, 1, -2], zoom: 6 },
];
const view = (D: number, level: number, p: [number, number, number]) => {
  const t = layerTransforms(D, segs)[level];
  return [p[0] * t.scale + t.offset[0], p[1] * t.scale + t.offset[1], p[2] * t.scale + t.offset[2]];
};

describe('depth', () => {
  it('عند D=0 المستوى الأول بحجمه وبمكانه', () => {
    const t = layerTransforms(0, segs)[0];
    expect(t.scale).toBeCloseTo(1);
    expect(t.offset[0]).toBeCloseTo(0);
  });
  it('الابن المختار بيوصل لمركز الشاشة عند D=k+1', () => {
    for (let k = 0; k < 3; k++) {
      const p = view(k + 1, k, segs[k].focus);
      expect(Math.hypot(p[0], p[1], p[2])).toBeLessThan(1e-9);
      expect(layerTransforms(k + 1, segs)[k + 1].scale).toBeCloseTo(1, 6);
    }
  });
  it('الابن المختار بيبدأ من مكانه الأصلي عند D=k (الاستمرارية بين المستويات)', () => {
    for (let k = 0; k < 3; k++) {
      const parent = view(k, k, segs[k].focus);
      const child = view(k, k + 1, [0, 0, 0]);
      expect(child[0]).toBeCloseTo(parent[0], 6);
      expect(child[1]).toBeCloseTo(parent[1], 6);
      expect(child[2]).toBeCloseTo(parent[2], 6);
    }
  });
  it('النقطة المختارة تتحرك بسلاسة (بلا قفزات) أثناء الانتقال', () => {
    let prev = view(0, 0, segs[0].focus);
    for (let D = 0.01; D <= 3; D += 0.01) {
      const k = Math.min(2, Math.floor(D));
      const cur = view(D, k, segs[k].focus);
      expect(Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2])).toBeLessThan(6);
      prev = cur;
    }
  });
  it('شفافية المستويات: واحد على الأقل ظاهر دايماً وكلها بين 0 و1', () => {
    for (let D = 0; D <= 3; D += 0.02) {
      const a = [0, 1, 2, 3].map((k) => levelAlpha(k, D));
      a.forEach((x) => {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      });
      expect(Math.max(...a)).toBeGreaterThan(0.55);
    }
  });
  it('مسافة الكاميرا متصلة وتساوي قياس الملاءمة عند المستويات', () => {
    const fits = [30, 24, 26, 22];
    fits.forEach((f, k) => expect(camDistance(k, fits)).toBeCloseTo(f, 6));
  });
});
