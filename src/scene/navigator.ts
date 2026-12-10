// المتنقّل: يمسك العمق D والمسار (منتج ← مكتبة ← عنصر) ويحرّك الانتقالات السينمائية.
import { LEVEL_COUNT } from './depth';
import { clamp } from '../data/rng';

export type Path = [number | null, number | null, number | null];

export interface NavEvents {
  /** بدء انتقال بين مستويين */
  transition?: (from: number, to: number, seconds: number) => void;
  /** استقرّ المشهد على مستوى */
  settle?: (level: number) => void;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
// بداية بطيئة سينمائية ثم اندفاع ثم هبوط ناعم
const cinematic = (t: number) => {
  const a = easeInOut(t);
  const b = 1 - Math.pow(1 - t, 4);
  return a * 0.62 + b * 0.38;
};

export class DepthNavigator {
  D = 0;
  path: Path = [null, null, null];
  events: NavEvents = {};
  /** سرعة التغير بالمستوى بالثانية (مُنعَّمة) */
  velocity = 0;
  private anim: { from: number; to: number; t: number; dur: number } | null = null;
  private gesture = false;
  private gestureFrom = 0;
  private lastD = 0;
  private settledLevel = 0;
  private zoomIn = 2.8;
  private zoomOut = 2.2;

  setDurations(zoomIn: number, zoomOut: number): void {
    this.zoomIn = zoomIn;
    this.zoomOut = zoomOut;
  }

  /** أقرب مستوى صحيح. */
  get level(): number {
    return clamp(Math.round(this.D), 0, LEVEL_COUNT - 1);
  }
  get animating(): boolean {
    return this.anim !== null;
  }
  get inGesture(): boolean {
    return this.gesture;
  }
  get settled(): boolean {
    return !this.anim && !this.gesture && Math.abs(this.D - Math.round(this.D)) < 0.003;
  }
  /** أعمق مستوى فيه اختيار صالح. */
  get maxLevel(): number {
    let n = 0;
    while (n < 3 && this.path[n] !== null) n++;
    return n;
  }

  private startAnim(to: number, seconds: number, announceFrom?: number): void {
    const from = this.D;
    if (Math.abs(to - from) < 1e-4) {
      this.D = to;
      this.finish(to);
      return;
    }
    this.anim = { from, to, t: 0, dur: seconds };
    const a = announceFrom ?? Math.round(from);
    if (a !== Math.round(to)) this.events.transition?.(a, Math.round(to), seconds);
  }

  /** ادخل للابن index من المستوى الحالي. */
  enter(index: number, seconds?: number): boolean {
    const L = Math.floor(this.D + 1e-6);
    if (L >= LEVEL_COUNT - 1 || this.anim) return false;
    if (Math.abs(this.D - L) > 0.02) return false;
    this.path[L] = index;
    this.startAnim(L + 1, seconds ?? this.zoomIn);
    return true;
  }

  /** ارجع مستوى فوق. */
  exit(seconds?: number): boolean {
    const L = Math.round(this.D);
    if (L <= 0 || this.anim) return false;
    this.startAnim(L - 1, seconds ?? this.zoomOut);
    return true;
  }

  /** اقفز لمستوى (للأعلى فقط، أو للأعمق إذا في مسار). */
  goTo(level: number, seconds?: number): boolean {
    const target = clamp(level, 0, this.maxLevel);
    if (target === Math.round(this.D) && !this.anim) return false;
    const dist = Math.abs(target - this.D);
    const dur = seconds ?? (target < this.D ? this.zoomOut : this.zoomIn) * (0.55 + 0.45 * Math.min(dist, 3) / 1.5);
    // لو في انتقال شغّال فوجهته أصلاً معلَنة: ما نكرر الصوت
    const announceFrom = this.anim ? Math.round(this.anim.to) : undefined;
    this.anim = null;
    this.startAnim(target, dur, announceFrom);
    return true;
  }

  beginGesture(): void {
    // لو في انتقال شغّال فهو أصلاً معلَن: نعتبر وجهته نقطة البداية
    this.gestureFrom = this.anim ? Math.round(this.anim.to) : Math.round(this.D);
    this.anim = null;
    this.gesture = true;
  }

  /** تحريك مباشر بالأصابع. needChild يرجع فهرس الابن الأقرب لمركز اللمس عند أول دخول. */
  dragDepth(delta: number, needChild: (level: number) => number | null): void {
    if (!this.gesture) this.beginGesture();
    let next = this.D + delta;
    next = clamp(next, 0, this.maxLevelForDrag());
    const L = Math.floor(next + 1e-6);
    if (next > this.D && L < LEVEL_COUNT - 1 && next > L + 0.0005) {
      const lvl = Math.floor(this.D + 1e-6) === L ? L : L;
      if (this.path[lvl] === null) {
        const c = needChild(lvl);
        if (c === null) next = lvl;
        else this.path[lvl] = c;
      }
    }
    this.D = clamp(next, 0, LEVEL_COUNT - 1);
  }

  private maxLevelForDrag(): number {
    return LEVEL_COUNT - 1;
  }

  endGesture(): void {
    if (!this.gesture) return;
    this.gesture = false;
    const L = Math.floor(this.D + 1e-6);
    const frac = this.D - L;
    const v = this.velocity;
    let target = L;
    if (L < LEVEL_COUNT - 1 && this.path[L] !== null && (frac > 0.34 || (v > 0.35 && frac > 0.06))) target = L + 1;
    if (v < -0.35 && frac < 0.94) target = L;
    const dur = (target > this.D ? this.zoomIn : this.zoomOut) * Math.max(0.35, Math.abs(target - this.D));
    this.startAnim(target, Math.max(0.5, dur), this.gestureFrom);
  }

  private finish(level: number): void {
    // نظّف المسار الأعمق من المستوى
    for (let i = level; i < 3; i++) this.path[i] = null;
    this.D = level;
    if (this.settledLevel !== level) this.settledLevel = level;
    this.events.settle?.(level);
  }

  update(dt: number): void {
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      const k = clamp(a.t / a.dur, 0, 1);
      this.D = a.from + (a.to - a.from) * cinematic(k);
      if (k >= 1) {
        this.anim = null;
        this.finish(a.to);
      }
    }
    const inst = dt > 0 ? (this.D - this.lastD) / dt : 0;
    this.velocity += (inst - this.velocity) * Math.min(1, dt * 10);
    this.lastD = this.D;
  }

  /** ضبط مباشر (للتصوير واللقطات). */
  jump(path: Path): void {
    this.anim = null;
    this.gesture = false;
    this.path = [...path] as Path;
    let L = 0;
    while (L < 3 && path[L] !== null) L++;
    this.D = L;
    this.lastD = L;
    this.velocity = 0;
    this.events.settle?.(L);
  }
}
