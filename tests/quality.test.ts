import { describe, expect, it } from 'vitest';
import { QualityController, pickInitialTier, type QualityConfig } from '../src/scene/quality';

const cfg: QualityConfig = { mode: 'auto', targetFps: 60, downBelow: 0.82, downHold: 1.6, upAbove: 0.97, upHold: 9, minFps: 30 };
const run = (q: QualityController, fps: number, sec: number) => {
  for (let t = 0; t < sec; t += 1 / fps) q.feed(1 / fps);
};

describe('quality', () => {
  it('جهاز أحمد (أدرينو 8xx) يبدأ عالي، والبرمجي خفيف', () => {
    expect(pickInitialTier({ renderer: 'ANGLE (Qualcomm, Adreno (TM) 840, OpenGL ES 3.2)' })).toBe('high');
    expect(pickInitialTier({ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))' })).toBe('low');
    expect(pickInitialTier({ renderer: 'Mali-G52', mobile: true, deviceMemory: 4 })).toBe('medium');
    expect(pickInitialTier({ renderer: 'unknown', mobile: true, deviceMemory: 2 })).toBe('low');
  });
  it('بيهبط درجة لما الإطارات تقل بشكل ثابت', () => {
    const q = new QualityController(cfg, 'high');
    run(q, 60, 3);
    expect(q.tier).toBe('high');
    run(q, 38, 6);
    expect(q.tier).not.toBe('high');
  });
  it('هبوط لحظي قصير ما بيغيّر شي', () => {
    const q = new QualityController(cfg, 'high');
    run(q, 60, 3);
    run(q, 20, 0.5);
    run(q, 60, 3);
    expect(q.tier).toBe('high');
  });
  it('بيطلع بس بعد ثبات طويل، وما بيتذبذب', () => {
    const q = new QualityController(cfg, 'medium');
    const changes: string[] = [];
    q.onChange = (t) => changes.push(t);
    run(q, 60, 4);
    expect(q.tier).toBe('medium');
    run(q, 60, 14);
    expect(q.tier).toBe('high');
    run(q, 35, 3); // لا يتحمّل: يهبط درجة
    expect(q.tier).toBe('medium');
    run(q, 60, 12); // برودة: ما يطلع فوراً
    expect(changes.length).toBeLessThanOrEqual(3);
  });
  it('تحت الدرجة الخفيفة: يخفض الدقة للطوارئ ولا ينزل للصفر', () => {
    const q = new QualityController(cfg, 'low');
    run(q, 24, 20);
    expect(q.resScale).toBeLessThan(1);
    expect(q.resScale).toBeGreaterThanOrEqual(0.55);
  });
  it('وضع يدوي ثابت', () => {
    const q = new QualityController({ ...cfg, mode: 'low' }, 'high');
    expect(q.tier).toBe('low');
    run(q, 15, 10);
    expect(q.tier).toBe('low');
    expect(q.resScale).toBe(1);
  });
});
