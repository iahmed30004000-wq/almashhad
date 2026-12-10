import { gauss, type Rand, type V3 } from './rng';

export function catmull(points: V3[], per: number): V3[] {
  if (points.length < 2) return points.slice();
  const out: V3[] = [];
  const P = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = P(i - 1);
    const p1 = P(i);
    const p2 = P(i + 1);
    const p3 = P(i + 2);
    for (let s = 0; s < per; s++) {
      const t = s / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const v: V3 = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        v[c] = 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3);
      }
      out.push(v);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** خيط عضوي من أ إلى ب: تعرّج عمودي ناعم، مش خط مستقيم ولا فوضى. */
export function organicPath(a: V3, b: V3, r: Rand, wobble = 0.12, ctrl = 5, per = 8): V3[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir: V3 = [dx / len, dy / len, dz / len];
  // قاعدة عمودية
  const up: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const n1: V3 = [dir[1] * up[2] - dir[2] * up[1], dir[2] * up[0] - dir[0] * up[2], dir[0] * up[1] - dir[1] * up[0]];
  const nl = Math.hypot(n1[0], n1[1], n1[2]) || 1;
  n1[0] /= nl;
  n1[1] /= nl;
  n1[2] /= nl;
  const n2: V3 = [dir[1] * n1[2] - dir[2] * n1[1], dir[2] * n1[0] - dir[0] * n1[2], dir[0] * n1[1] - dir[1] * n1[0]];
  const pts: V3[] = [a];
  for (let i = 1; i < ctrl; i++) {
    const t = i / ctrl;
    const amp = len * wobble * Math.sin(Math.PI * t);
    const o1 = gauss(r) * amp;
    const o2 = gauss(r) * amp;
    pts.push([a[0] + dx * t + n1[0] * o1 + n2[0] * o2, a[1] + dy * t + n1[1] * o1 + n2[1] * o2, a[2] + dz * t + n1[2] * o1 + n2[2] * o2]);
  }
  pts.push(b);
  return catmull(pts, per);
}

export function polylineLength(p: V3[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
  return l;
}
