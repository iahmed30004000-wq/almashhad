import { organicPath, polylineLength } from '../../data/curves';
import { gauss, range, type Rand, type V3 } from '../../data/rng';
import { PointsBuf, RibbonBuf } from '../gl';
import { mix, whiten, type RGB } from '../palette';

export interface FilamentOpts {
  r: Rand;
  ribbons: RibbonBuf;
  dust: PointsBuf;
  a: V3;
  b: V3;
  colA: RGB;
  colB: RGB;
  width: number;
  bright: number;
  tendrils: number;
  dustPerUnit: number;
  dustSize: number;
  wobble?: number;
  pulse?: boolean;
  trimA?: number;
  trimB?: number;
  libs?: [number, number];
  /** عدد النقاط التحكمية (أكثر = تعرّج أنعم) */
  ctrl?: number;
  depthTendril?: number;
}

const along = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** خيط كوني: سميك عند العقد، رفيع بالمنتصف، مع تفرعات وغبار ونبضات ضوء. */
export function addFilament(o: FilamentOpts): void {
  const { r } = o;
  const len0 = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1], o.b[2] - o.a[2]);
  if (len0 < 1e-3) return;
  const ta = (o.trimA ?? 0) / len0;
  const tb = 1 - (o.trimB ?? 0) / len0;
  const a = along(o.a, o.b, ta);
  const b = along(o.a, o.b, tb);
  const path = organicPath(a, b, r, o.wobble ?? 0.06, o.ctrl ?? 4, 8);
  const total = polylineLength(path);
  const libA = o.libs ? o.libs[0] : -1;
  const libB = o.libs ? o.libs[1] : -1;
  const width = (t: number) => o.width * (0.42 + 1.15 * Math.pow(Math.abs(2 * t - 1), 2.4));
  const col = (t: number): RGB => mix(o.colA, o.colB, t);
  o.ribbons.line(path, width, col, o.bright, {
    speed: o.pulse === false ? 0 : range(r, 1.4, 2.8) * (r() < 0.5 ? 1 : -1),
    period: o.pulse === false ? 0 : range(r, 6, 11),
    phase: r(),
    libs: o.libs,
  });
  // غبار على طول الخيط، أكثف عند الأطراف
  const step = 1 / o.dustPerUnit;
  for (let l = 0; l < total; l += step) {
    const t = l / total;
    const i = Math.min(path.length - 1, Math.floor(t * (path.length - 1)));
    const p = path[i];
    const dens = 0.35 + 1.1 * Math.pow(Math.abs(2 * t - 1), 2);
    if (r() > dens) continue;
    const sp = 0.05 + o.width * 3.4 * (0.6 + Math.abs(2 * t - 1));
    const c = whiten(col(t), r() * 0.45);
    o.dust.add([p[0] + gauss(r) * sp, p[1] + gauss(r) * sp, p[2] + gauss(r) * sp], c, o.bright * range(r, 0.25, 0.85), o.dustSize * range(r, 0.45, 1.5), r(), t < 0.5 ? libA : libB);
  }
  // تفرعات رفيعة
  const depth = o.depthTendril ?? 1;
  for (let k = 0; k < o.tendrils; k++) {
    const t = range(r, 0.15, 0.85);
    const i = Math.floor(t * (path.length - 1));
    const base = path[i];
    const dir = [gauss(r), gauss(r), gauss(r)];
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const L = total * range(r, 0.16, 0.38);
    const end: V3 = [base[0] + (dir[0] / dl) * L, base[1] + (dir[1] / dl) * L, base[2] + (dir[2] / dl) * L];
    const c = col(t);
    if (depth > 0) {
      addFilament({ ...o, a: base, b: end, colA: c, colB: whiten(c, 0.1), width: o.width * 0.38, bright: o.bright * 0.55, tendrils: Math.floor(o.tendrils / 3), dustPerUnit: o.dustPerUnit * 0.6, trimA: 0, trimB: 0, depthTendril: depth - 1, ctrl: 3, wobble: 0.09, libs: o.libs });
    }
  }
}
