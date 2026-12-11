import { describe, expect, it } from 'vitest';
import { PerfCheck } from '../src/ui/perf';

const scratch = new Float32Array(4096);
const fill = (vals: number[]) => Float32Array.from(vals);

describe('فحص الأداء: الحساب', () => {
  it('60 إطار ثابتة = سرعة 60 وأبطأ 5% تحت الحد', () => {
    const ms = fill(new Array<number>(200).fill(1000 / 60));
    const r = PerfCheck.summarize(ms, 200, scratch, 22);
    expect(Math.round(r.fps)).toBe(60);
    expect(r.p95).toBeCloseTo(16.67, 1);
    expect(r.worst).toBeCloseTo(16.67, 1);
    expect(r.ok).toBe(true);
  });

  it('وقفة وحدة كبيرة بتظهر بأسوأ إطار بس ما بتفشّل أبطأ 5% لو الباقي سريع', () => {
    const arr = new Array<number>(200).fill(10);
    arr[50] = 400;
    const r = PerfCheck.summarize(fill(arr), 200, scratch, 22);
    expect(r.worst).toBe(400);
    expect(r.p95).toBe(10);
    expect(r.ok).toBe(true);
  });

  it('لو أكثر من 5% من الإطارات بطيئة بيفشل', () => {
    const arr = new Array<number>(100).fill(10);
    for (let i = 0; i < 10; i++) arr[i] = 45;
    const r = PerfCheck.summarize(fill(arr), 100, scratch, 22);
    expect(r.p95).toBe(45);
    expect(r.ok).toBe(false);
  });

  it('بدون عينات = مش ناجح (ما بنعطي نجاح من الفراغ)', () => {
    const r = PerfCheck.summarize(fill([]), 0, scratch, 22);
    expect(r.ok).toBe(false);
    expect(r.frames).toBe(0);
  });
});
