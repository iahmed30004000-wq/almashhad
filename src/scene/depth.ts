// رياضيات العمق: رقم واحد متصل D من 0 إلى 3. كل شي ثاني بينحسب منه.
// المستويات متداخلة: محتوى كل مستوى هو «كبير» لما نكون عنده، وبيظهر كنقطة صغيرة داخل أبوه.
import { clamp, smoothstep, type V3 } from '../data/rng';

export interface Segment {
  /** موضع الابن المختار بإحداثيات هالمستوى المحلية */
  focus: V3;
  /** نسبة التكبير لما ندخل فيه (نصف قطر محتوى المستوى التالي ÷ نصف قطر الابن بهالمستوى) */
  zoom: number;
}

export interface LayerXf {
  scale: number;
  offset: V3;
}

export const LEVEL_COUNT = 4;

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function layerTransforms(D: number, segs: (Segment | null)[], defaultZoom = 6): LayerXf[] {
  const d = clamp(D, 0, LEVEL_COUNT - 1);
  const seg = (k: number): Segment => segs[k] ?? { focus: [0, 0, 0], zoom: defaultZoom };
  const cum = [1];
  const A: V3[] = [[0, 0, 0]];
  for (let k = 0; k < LEVEL_COUNT - 1; k++) {
    const s = seg(k);
    cum.push(cum[k] * s.zoom);
    A.push([A[k][0] + s.focus[0] / cum[k], A[k][1] + s.focus[1] / cum[k], A[k][2] + s.focus[2] / cum[k]]);
  }
  const k = Math.min(LEVEL_COUNT - 2, Math.floor(d));
  const u = d - k;
  const sk = seg(k);
  const s = cum[k] * Math.pow(sk.zoom, u);
  const g = smoother(u);
  const fk = sk.focus;
  const T: V3 = [A[k + 1][0] - (fk[0] * (1 - g)) / s, A[k + 1][1] - (fk[1] * (1 - g)) / s, A[k + 1][2] - (fk[2] * (1 - g)) / s];
  const out: LayerXf[] = [];
  for (let j = 0; j < LEVEL_COUNT; j++) {
    out.push({ scale: s / cum[j], offset: [s * (A[j][0] - T[0]), s * (A[j][1] - T[1]), s * (A[j][2] - T[2])] });
  }
  return out;
}

/** المسافة بين الكاميرا والمركز: تتغير بسلاسة بين مقاسات ملاءمة كل مستوى. */
export function camDistance(D: number, fits: number[]): number {
  const d = clamp(D, 0, LEVEL_COUNT - 1);
  const k = Math.min(LEVEL_COUNT - 2, Math.floor(d));
  const u = smoother(d - k);
  return Math.exp(Math.log(fits[k]) * (1 - u) + Math.log(fits[k + 1]) * u);
}

/** شفافية محتوى المستوى k عند العمق D. */
export function levelAlpha(k: number, D: number): number {
  const x = D - k;
  const fadeIn = k === 0 ? 1 : smoothstep(-0.92, -0.28, x);
  const fadeOut = k === LEVEL_COUNT - 1 ? 1 : 1 - smoothstep(0.42, 0.97, x);
  return fadeIn * fadeOut;
}

/** أقرب مستوى «مستقر» وفق اتجاه الحركة (للنقل بعد رفع الإصبع). */
export function settleLevel(D: number, velocity: number): number {
  const base = Math.round(D);
  const lean = clamp(velocity * 0.35, -0.5, 0.5);
  return clamp(Math.round(D + lean), 0, LEVEL_COUNT - 1) || base;
}
