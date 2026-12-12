import * as THREE from 'three';
import { BILLBOARD_FRAG, BILLBOARD_VERT, POINTS_FRAG, POINTS_VERT, RIBBON_FRAG, RIBBON_VERT } from './shaders/materials';
import { hashStr } from '../data/rng';
import type { V3 } from '../data/rng';

export const LIB_COUNT = 16;

/** قيم مشتركة بين كل المواد (نفس الكائنات بالمرجع). */
export interface Shared {
  uTime: THREE.IUniform<number>;
  uRes: THREE.IUniform<THREE.Vector2>;
  uPersp: THREE.IUniform<number>;
  uNear: THREE.IUniform<number>;
  uLibAlpha: THREE.IUniform<number[]>;
  uVol: THREE.IUniform<THREE.Data3DTexture>;
  uSmokeSpeed: THREE.IUniform<number>;
  uSmokeOn: THREE.IUniform<number>;
  uWinner: THREE.IUniform<THREE.Color>;
  uRefused: THREE.IUniform<THREE.Color>;
  uPulseOn: THREE.IUniform<number>;
  uPulseSpeed: THREE.IUniform<number>;
  uPulseCol: THREE.IUniform<THREE.Color>;
  uMinPx: THREE.IUniform<number>;
  uMaxPx: THREE.IUniform<number>;
  uTwinkle: THREE.IUniform<number>;
  uGlowSpread: THREE.IUniform<number>;
}

export function createShared(): Shared {
  return {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uPersp: { value: 1 },
    uNear: { value: 1.2 },
    uLibAlpha: { value: new Array<number>(LIB_COUNT).fill(1) },
    uVol: { value: makeVolumeTexture() },
    uSmokeSpeed: { value: 1 },
    uSmokeOn: { value: 1 },
    uWinner: { value: new THREE.Color('#ffd27a') },
    uRefused: { value: new THREE.Color('#ff3b4e') },
    uPulseOn: { value: 1 },
    uPulseSpeed: { value: 1 },
    uPulseCol: { value: new THREE.Color('#e9fbff') },
    uMinPx: { value: 1.6 },
    uMaxPx: { value: 96 },
    uTwinkle: { value: 1 },
    uGlowSpread: { value: 3.2 },
  };
}

/** مجموعة قيم خاصة بكل طبقة (مستوى). */
export interface LayerUniforms {
  uFade: THREE.IUniform<number>;
  uScale: THREE.IUniform<number>;
  uDim: THREE.IUniform<number>;
  uFocusR: THREE.IUniform<number>;
  uFocus: THREE.IUniform<THREE.Vector3>;
}
export function createLayerUniforms(): LayerUniforms {
  return {
    uFade: { value: 1 },
    uScale: { value: 1 },
    uDim: { value: 0 },
    uFocusR: { value: 6 },
    uFocus: { value: new THREE.Vector3() },
  };
}

// ───────── نسيج الضباب ثلاثي الأبعاد (مخبوز مرة وحدة)
function tile3(x: number, y: number, z: number, p: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const sz = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number, c: number) => {
    const m = (v: number) => ((v % p) + p) % p;
    let n = (m(a) * 374761393 + m(b) * 668265263 + m(c) * 2147483647 + seed * 1274126177) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), sx), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), sx), sy),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), sx), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), sx), sy),
    sz,
  );
}

export function bakeVolume(size: number): Uint8Array {
  const data = new Uint8Array(size * size * size * 4);
  const base = 4;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const o = (z * size * size + y * size + x) * 4;
        for (let c = 0; c < 4; c++) {
          let amp = 0.5;
          let sum = 0;
          let norm = 0;
          for (let oct = 0; oct < 3; oct++) {
            const p = base << oct;
            const k = p / size;
            let v = tile3(x * k, y * k, z * k, p, 7 + c * 31 + oct * 5);
            if (c === 2) v = 1 - Math.abs(v * 2 - 1);
            sum += amp * v;
            norm += amp;
            amp *= 0.5;
          }
          let out = sum / norm;
          if (c === 0 || c === 1) out = Math.min(1, Math.max(0, (out - 0.5) * 1.5 + 0.5));
          data[o + c] = Math.round(out * 255);
        }
      }
    }
  }
  return data;
}

export function makeVolumeTexture(size = 48): THREE.Data3DTexture {
  const tex = new THREE.Data3DTexture(bakeVolume(size), size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export const SCREEN_BLEND = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcColorFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  depthTest: false,
  depthWrite: false,
  transparent: true,
} as const;

function mat(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms, ...SCREEN_BLEND });
  return m;
}

export function pointsMaterial(sh: Shared, lu: LayerUniforms): THREE.ShaderMaterial {
  return mat(POINTS_VERT, POINTS_FRAG, { ...sh, ...lu });
}
export function ribbonMaterial(sh: Shared, lu: LayerUniforms, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return mat(RIBBON_VERT, RIBBON_FRAG, {
    ...sh,
    ...lu,
    uTailLen: { value: 1.3 },
    uHeadW: { value: 0.22 },
    uPulseAmp: { value: 1 },
    uHead: { value: -1 },
    uTrailLen: { value: 2.5 },
    uTrailAmp: { value: 0.0 },
    uSparkAmp: { value: 1 },
    ...extra,
  });
}
export function billboardMaterial(sh: Shared, lu: LayerUniforms): THREE.ShaderMaterial {
  return mat(BILLBOARD_VERT, BILLBOARD_FRAG, { ...sh, ...lu });
}

// ───────── نقاط
export interface PointsData {
  pos: number[];
  col: number[]; // rgba
  info: number[]; // size, phase, lib, flare
}
export class PointsBuf implements PointsData {
  pos: number[] = [];
  col: number[] = [];
  info: number[] = [];
  add(p: V3, rgb: [number, number, number], bright: number, size: number, phase: number, lib = -1, flare = 0): void {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(rgb[0], rgb[1], rgb[2], bright);
    this.info.push(size, phase, lib, flare);
  }
  get count(): number {
    return this.pos.length / 3;
  }
}
export function buildPoints(d: PointsData, material: THREE.Material): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(d.col, 4));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(d.info, 4));
  const p = new THREE.Points(g, material);
  p.frustumCulled = false;
  return p;
}

// ───────── لوحات
export class BillboardBuf {
  pos: number[] = [];
  col: number[] = [];
  info: number[] = [];
  /** kind: 0 هالة، 1 ضباب، 2 عصبون، 3 لمعة. ex: حالة العنصر. libIdx: -1 بلا */
  add(p: V3, rgb: [number, number, number], alpha: number, size: number, kind: number, phase: number, ex = 0, libIdx = -1): void {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(rgb[0], rgb[1], rgb[2], alpha);
    this.info.push(size, phase, kind, libIdx >= 0 ? 100 * (libIdx + 1) + ex : ex);
  }
  get count(): number {
    return this.pos.length / 3;
  }
}
const QUAD = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]);
export function quadGeometry(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('corner', new THREE.BufferAttribute(QUAD.slice(), 2));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)); // مطلوب شكلياً
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
export function buildBillboards(b: BillboardBuf, material: THREE.Material): THREE.Mesh {
  const g = quadGeometry();
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(b.pos), 3));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(b.col), 4));
  g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(new Float32Array(b.info), 4));
  g.instanceCount = b.count;
  const m = new THREE.Mesh(g, material);
  m.frustumCulled = false;
  return m;
}

// ───────── شرائط
export class RibbonBuf {
  a: number[] = [];
  w: number[] = [];
  col: number[] = [];
  pulse: number[] = [];
  /** يضيف خط متعدد النقاط. width: رقم أو دالة (t بين 0 و1، طول القوس). يرجع طول القوس الكلي. */
  line(
    pts: V3[],
    width: number | ((t: number, l: number) => number),
    rgb: [number, number, number] | ((t: number) => [number, number, number]),
    bright: number | ((t: number) => number),
    opt: { speed?: number; period?: number; phase?: number; node?: (t: number) => number; arc0?: number; libs?: [number, number] } = {},
  ): number {
    let total = 0;
    const ls: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      ls.push(total);
    }
    const arc0 = opt.arc0 ?? 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const t0 = total > 0 ? ls[i] / total : 0;
      const t1 = total > 0 ? ls[i + 1] / total : 1;
      const w0 = typeof width === 'number' ? width : width(t0, ls[i]);
      const w1 = typeof width === 'number' ? width : width(t1, ls[i + 1]);
      const br = typeof bright === 'number' ? bright : bright((t0 + t1) / 2);
      const node = (opt.node ? opt.node((t0 + t1) / 2) : 0) + (opt.libs ? 10 * (opt.libs[0] + 1) + 1000 * (opt.libs[1] + 1) : 0);
      this.a.push(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]);
      this.w.push(w0, w1, arc0 + ls[i], arc0 + ls[i + 1]);
      const c = typeof rgb === 'function' ? rgb((t0 + t1) / 2) : rgb;
      this.col.push(c[0], c[1], c[2], br);
      this.pulse.push(opt.speed ?? 0, opt.period ?? 0, opt.phase ?? 0, node);
    }
    return total;
  }
  get count(): number {
    return this.w.length / 4;
  }
}
export function buildRibbons(b: RibbonBuf, material: THREE.Material): THREE.Mesh {
  const g = quadGeometry();
  // y = -1 أو 1 عبر الشريط، x = 0 أو 1 على طوله
  g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2));
  const A = new Float32Array(b.a);
  const ibuf = new THREE.InstancedInterleavedBuffer(A, 6);
  g.setAttribute('aA', new THREE.InterleavedBufferAttribute(ibuf, 3, 0));
  g.setAttribute('aB', new THREE.InterleavedBufferAttribute(ibuf, 3, 3));
  g.setAttribute('aW', new THREE.InstancedBufferAttribute(new Float32Array(b.w), 4));
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(b.col), 4));
  g.setAttribute('aPulse', new THREE.InstancedBufferAttribute(new Float32Array(b.pulse), 4));
  g.instanceCount = b.count;
  const m = new THREE.Mesh(g, material);
  m.frustumCulled = false;
  return m;
}

/** keep: مادة بتعيش أطول من المحتوى (ما بنتلفها: إتلافها بيفرض إعادة ترجمة برنامجها). */
export function disposeObject(o: THREE.Object3D, keep: THREE.Material | null = null): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x !== keep && x.dispose());
    else if (mat !== keep) mat?.dispose();
  });
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function seedFrom(s: string): number {
  return hashStr(s);
}
