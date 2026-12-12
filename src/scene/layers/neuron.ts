import * as THREE from 'three';
import { catmull, polylineLength } from '../../data/curves';
import { R_NEURON, type Item } from '../../data/model';
import { clamp, gauss, mulberry32, range, smoothstep, unitSphere, type Rand, type V3 } from '../../data/rng';
import { SOMA_FRAG, SOMA_VERT } from '../shaders/materials';
import {
  BillboardBuf,
  PointsBuf,
  RibbonBuf,
  SCREEN_BLEND,
  billboardMaterial,
  buildBillboards,
  buildPoints,
  buildRibbons,
  createLayerUniforms,
  disposeObject,
  pointsMaterial,
  quadGeometry,
  ribbonMaterial,
  type Shared,
} from '../gl';
import { mix, whiten, type Palette, type RGB } from '../palette';
import { T } from '../../i18n/ar';
import type { Anchor, FrameCtx, Layer, LayerDeps } from './layer';

/** رأس الحركة: لما نبني محور العصبون، ونشغّل الإشارة الكهربائية (جهد الفعل) عليه. */
export interface SpikeState {
  active: boolean;
  /** 0..1 تقدّم الرأس على المحور */
  progress: number;
  integrate: number;
  fireCount: number;
}

export interface NeuronEvents {
  fire?: () => void;
  node?: (index: number, total: number) => void;
  arrive?: (index: number) => void;
}

function slicePath(path: V3[], cum: number[], l0: number, l1: number): V3[] {
  const at = (l: number): V3 => {
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[m] <= l) lo = m;
      else hi = m;
    }
    const seg = cum[hi] - cum[lo] || 1;
    const t = clamp((l - cum[lo]) / seg, 0, 1);
    return [path[lo][0] + (path[hi][0] - path[lo][0]) * t, path[lo][1] + (path[hi][1] - path[lo][1]) * t, path[lo][2] + (path[hi][2] - path[lo][2]) * t];
  };
  const out: V3[] = [at(l0)];
  for (let i = 0; i < cum.length; i++) if (cum[i] > l0 && cum[i] < l1) out.push(path[i]);
  out.push(at(l1));
  return out;
}

function cumulative(path: V3[]): number[] {
  const c = [0];
  for (let i = 1; i < path.length; i++) c.push(c[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]));
  return c;
}

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

interface Bouton {
  pos: V3;
  arc: number;
  target: V3;
}

/** المستوى 3: عصبون واحد بتفاصيله: جسم بدخان، زوائد شجرية، محور بغمد ميالين، تفرعات طرفية، وتيار عصبي حقيقي. */
export class NeuronLayer implements Layer {
  readonly level = 3;
  readonly group = new THREE.Group();
  readonly uniforms = createLayerUniforms();
  private shared: Shared;
  private palette: Palette;
  private item: Item | null = null;
  private libId: string = 'hooks';
  readonly inner = new THREE.Group();
  private content = new THREE.Group();
  private somaMat: THREE.ShaderMaterial | null = null;
  private axonMat: THREE.ShaderMaterial | null = null;
  private dendMat: THREE.ShaderMaterial | null = null;
  private dynamic: { mesh: THREE.Mesh; count: number; boutons: number; targets: number } | null = null;
  private particles: { mesh: THREE.Points; pos: Float32Array; col: Float32Array; vel: number[]; life: number[]; n: number } | null = null;
  private dustPoints: THREE.Points | null = null;
  private boutons: Bouton[] = [];
  private nodeArcs: number[] = [];
  private axonLen = 1;
  private totalArc = 1;
  private density = 1;
  private steps = 28;
  private landscape = false;
  /** رقم دورة آخر شرارة انطلقت (عشان ما تتكرر بنفس الدورة) */
  private firedCycle = -1;
  private rand: Rand = mulberry32(5);
  private partAnchors: Anchor[] = [];
  readonly events: NeuronEvents = {};
  readonly spike: SpikeState = { active: false, progress: 0, integrate: 0, fireCount: 0 };

  // مؤقّت التتابع
  private t = 0;
  private armed = true;
  private lastNode = -1;
  private arrived = new Set<number>();
  private arrivedAt: number[] = [];
  private fireRequest = false;
  private sinceStart = 0;

  constructor(deps: LayerDeps) {
    this.shared = deps.shared;
    this.palette = deps.palette;
    this.group.add(this.inner);
    this.inner.add(this.content);
    this.uniforms.uFocusR.value = 20;
    this.somaMat = this.makeSoma();
  }

  /** مادة الجسم (حجم دخان) وحدة بتعيش طول العمر: ما بنتلفها عند كل دخول، فبرنامجها بيبقى مترجَم ومفعّل (إتلافه وإعادة ترجمته كل دخول كان توقف حوالي ثانية). */
  private makeSoma(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: SOMA_VERT,
      fragmentShader: SOMA_FRAG,
      uniforms: {
        ...this.shared,
        ...this.uniforms,
        uCenter: { value: new THREE.Vector3(0, 0, 0) },
        uRadius: { value: R_NEURON },
        uRot: { value: new THREE.Matrix3() },
        uColor: { value: new THREE.Color(1, 1, 1) },
        uSpikeCol: { value: new THREE.Color(...this.palette.spark) },
        uSpike: { value: 0 },
        uHillock: { value: 0 },
        uIntegrate: { value: 0 },
        uSteps: { value: this.steps },
        uSeed: { value: 0 },
        uHillockPos: { value: new THREE.Vector3(0, 0.95, 0) },
      },
      ...SCREEN_BLEND,
    });
  }

  get current(): Item | null {
    return this.item;
  }

  setItem(it: Item | null, libId: string): void {
    if (this.item === it && this.libId === libId) return;
    this.item = it;
    this.libId = libId;
    this.rebuild();
  }

  setLandscape(v: boolean): void {
    this.landscape = v;
    this.inner.rotation.z = v ? -Math.PI / 2 : 0;
    this.inner.updateMatrix();
  }

  /** مركز الكتلة البصري للعصبون (بوحدات الطبقة) — الكاميرا بتتمركز عليه. */
  centerOffset(): V3 {
    return this.landscape ? [7.5, 0, 0] : [0, 7.5, 0];
  }

  setSteps(n: number): void {
    this.steps = n;
  }

  /** إطلاق شرارة يدوياً (لمسة على العصبون). */
  fire(): void {
    this.fireRequest = true;
  }

  private rebuild(): void {
    disposeObject(this.content, this.somaMat);
    this.content.clear();
    this.boutons = [];
    this.nodeArcs = [];
    this.particles = null;
    this.dynamic = null;
    this.firedCycle = -1;
    this.dustPoints = null;
    const it = this.item;
    if (!it) return;
    const { shared, palette } = this;
    const col = palette.lib[this.libId];
    const r = mulberry32(it.seed ^ 0x5eed);
    this.rand = r;
    const win = it.state === 'win';
    const tint: RGB = win ? mix(col, palette.winner, 0.5) : it.state === 'refused' ? palette.refused : col;
    const rho = R_NEURON;

    const dendRib = new RibbonBuf();
    const axonRib = new RibbonBuf();
    const bill = new BillboardBuf();
    const spec = new PointsBuf();
    const dust = new PointsBuf();

    // ─ الزوائد الشجرية: تتفرع بالنصف السفلي والجانبين
    const nPrimary = 5 + Math.floor(r() * 3);
    const dendrite = (start: V3, dir: V3, len: number, w: number, depth: number, arc0: number): void => {
      const pts: V3[] = [start];
      let p = start;
      let d = dir;
      const step = 0.42;
      const n = Math.max(3, Math.floor(len / step));
      for (let i = 0; i < n; i++) {
        d = norm([d[0] + gauss(r) * 0.22, d[1] + gauss(r) * 0.22 - 0.015, d[2] + gauss(r) * 0.22]);
        p = [p[0] + d[0] * step, p[1] + d[1] * step, p[2] + d[2] * step];
        pts.push(p);
      }
      const sm = catmull(pts, 3);
      const L = polylineLength(sm);
      dendRib.line(sm, (t) => w * (1 - t * 0.78), tint, 0.62 - depth * 0.06, { speed: -range(r, 1.2, 2.4), period: range(r, 3.5, 6), phase: r(), arc0 });
      // أشواك على طول الفرع
      for (let k = 0; k < sm.length; k += 2) if (r() < 0.55) spec.add([sm[k][0] + gauss(r) * 0.05, sm[k][1] + gauss(r) * 0.05, sm[k][2] + gauss(r) * 0.05], whiten(tint, 0.4), range(r, 0.4, 0.95), range(r, 0.07, 0.13), r());
      if (depth < 3) {
        const forks = depth === 0 ? 2 : r() < 0.7 ? 2 : 1;
        for (let f = 0; f < forks; f++) {
          const at = Math.floor(sm.length * range(r, 0.4, 0.75));
          const base = sm[at];
          const tangent = norm([sm[Math.min(at + 1, sm.length - 1)][0] - sm[at][0], sm[Math.min(at + 1, sm.length - 1)][1] - sm[at][1], sm[Math.min(at + 1, sm.length - 1)][2] - sm[at][2]]);
          const side = unitSphere(r);
          const nd = norm([tangent[0] + side[0] * 0.9, tangent[1] + side[1] * 0.9, tangent[2] + side[2] * 0.9]);
          dendrite(base, nd, len * range(r, 0.5, 0.7), w * 0.62, depth + 1, arc0 + L * (at / sm.length));
        }
      } else {
        const tip = sm[sm.length - 1];
        bill.add(tip, whiten(tint, 0.3), 0.5, 0.2, 0, 0);
      }
    };
    for (let i = 0; i < nPrimary; i++) {
      const a = (i / nPrimary) * Math.PI * 2 + r() * 0.6;
      const down = -range(r, 0.15, 0.95);
      const dir = norm([Math.cos(a), down, Math.sin(a)]);
      const start: V3 = [dir[0] * rho * 0.82, dir[1] * rho * 0.82, dir[2] * rho * 0.82];
      dendrite(start, dir, range(r, 3.4, 5), 0.2, 0, rho * 0.18);
    }

    // ─ المحور: التلة المحورية ثم غمد ميالين وعقد رانفييه
    const axisPts: V3[] = [[0, rho * 0.85, 0]];
    let ax = 0;
    let az = 0;
    const yEnd = 15.5;
    for (let i = 1; i <= 6; i++) {
      ax += gauss(r) * 0.8;
      az += gauss(r) * 0.8;
      ax = clamp(ax, -2.6, 2.6);
      az = clamp(az, -2.6, 2.6);
      const y = rho * 0.85 + ((yEnd - rho * 0.85) * i) / 6;
      axisPts.push([ax * Math.sin((Math.PI * i) / 6 + 0.2), y, az * Math.sin((Math.PI * i) / 6 + 0.2)]);
    }
    const axon = catmull(axisPts, 10);
    const cum = cumulative(axon);
    const L = cum[cum.length - 1];
    this.axonLen = L;
    const ais = 1.15; // الجزء الأول المتناقص
    axonRib.line(slicePath(axon, cum, 0, ais), (t) => 0.5 - t * 0.32, tint, 0.95, { arc0: 0 });
    const myel = 1.55;
    const nodeW = 0.13;
    let l = ais;
    let n = 0;
    while (l < L - 0.2) {
      const a1 = Math.min(L, l + myel);
      const seg = slicePath(axon, cum, l, a1);
      axonRib.line(seg, (t) => 0.1 + 0.115 * Math.pow(Math.sin(Math.PI * clamp(t, 0.02, 0.98)), 0.55), tint, 0.55, { arc0: l });
      const a2 = Math.min(L, a1 + nodeW);
      if (a2 > a1) {
        axonRib.line(slicePath(axon, cum, a1, a2), 0.06, whiten(tint, 0.5), 1.0, { arc0: a1, node: () => 1 });
        this.nodeArcs.push((a1 + a2) / 2);
      }
      l = a2;
      n++;
      if (n > 40) break;
    }

    // ─ التفرعات الطرفية والأزرار المشبكية
    const E = axon[axon.length - 1];
    const nb = 4;
    this.boutons = [];
    const terminal = (start: V3, dir: V3, len: number, w: number, depth: number, arc0: number): void => {
      const pts: V3[] = [start];
      let p = start;
      let d = dir;
      const n2 = Math.max(3, Math.floor(len / 0.4));
      for (let i = 0; i < n2; i++) {
        d = norm([d[0] + gauss(r) * 0.12, d[1] + gauss(r) * 0.1, d[2] + gauss(r) * 0.12]);
        p = [p[0] + d[0] * 0.4, p[1] + d[1] * 0.4, p[2] + d[2] * 0.4];
        pts.push(p);
      }
      const sm = catmull(pts, 3);
      const Lb = polylineLength(sm);
      axonRib.line(sm, (t) => w * (1 - t * 0.5), tint, 0.85, { arc0 });
      if (depth < 1 && r() < 0.9) {
        const at = Math.floor(sm.length * range(r, 0.45, 0.65));
        const q = sm[at];
        const side = unitSphere(r);
        terminal(q, norm([d[0] + side[0] * 0.8, d[1] * 0.8 + 0.2, d[2] + side[2] * 0.8]), len * 0.55, w * 0.7, depth + 1, arc0 + Lb * (at / sm.length));
      }
      const tip = sm[sm.length - 1];
      this.boutons.push({ pos: tip, arc: arc0 + Lb, target: [tip[0] + d[0] * 2.3, tip[1] + d[1] * 2.3, tip[2] + d[2] * 2.3] });
    };
    for (let i = 0; i < nb; i++) {
      const ang = (i / nb) * Math.PI * 2 + r();
      const spread = range(r, 0.35, 0.8);
      terminal(E, norm([Math.cos(ang) * spread, 1, Math.sin(ang) * spread]), range(r, 2.2, 3.2), 0.1, 0, L);
    }
    this.totalArc = Math.max(...this.boutons.map((b) => b.arc), L);

    // أزرار + جسيمات الناقل العصبي + أهداف خافتة
    const boutonBill = new BillboardBuf();
    this.boutons.forEach((b) => boutonBill.add(b.pos, whiten(tint, 0.5), 0.55, 0.55, 0, 0));
    const targets: Bouton[] = this.boutons.filter((_, i) => i % 2 === 0).slice(0, 3);
    targets.forEach((tg) => {
      bill.add(tg.target, mix(tint, palette.nebB, 0.35), 0.55, 2.0, 2, r(), 0);
      const base = tg.target;
      for (let h = 0; h < 5; h++) {
        const u = unitSphere(r);
        const e: V3 = [base[0] + u[0] * 1.5, base[1] + u[1] * 1.5, base[2] + u[2] * 1.5];
        dendRib.line([base, [(base[0] + e[0]) / 2 + gauss(r) * 0.1, (base[1] + e[1]) / 2 + gauss(r) * 0.1, (base[2] + e[2]) / 2], e], (t) => 0.06 * (1 - t * 0.6), mix(tint, palette.nebB, 0.4), 0.35, { speed: -1.5, period: 2.5, phase: r() });
      }
    });
    // مؤثرات ديناميكية: أزرار + وميض أهداف
    const dynBill = new BillboardBuf();
    this.boutons.forEach((b) => dynBill.add(b.pos, [1, 1, 1], 0, 2.4, 0, 0));
    targets.forEach((tg) => dynBill.add(tg.target, whiten(tint, 0.4), 0, 5.2, 0, 0));
    const dynMat = billboardMaterial(shared, this.uniforms);
    const dynMesh = buildBillboards(dynBill, dynMat);
    dynMesh.renderOrder = 36;
    this.dynamic = { mesh: dynMesh, count: dynBill.count, boutons: this.boutons.length, targets: targets.length };

    // جسيمات الناقل
    const pn = 160;
    const ppos = new Float32Array(pn * 3);
    const pcol = new Float32Array(pn * 4);
    const pinfo = new Float32Array(pn * 4);
    for (let i = 0; i < pn; i++) pinfo.set([0.11, r(), -1, 0], i * 4);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
    pg.setAttribute('aCol', new THREE.BufferAttribute(pcol, 4));
    pg.setAttribute('aInfo', new THREE.BufferAttribute(pinfo, 4));
    const pmat = pointsMaterial(shared, this.uniforms);
    const pm = new THREE.Points(pg, pmat);
    pm.frustumCulled = false;
    pm.renderOrder = 37;
    this.particles = { mesh: pm, pos: ppos, col: pcol, vel: new Array<number>(pn * 3).fill(0), life: new Array<number>(pn).fill(0), n: pn };

    // غبار خارج الخلية
    for (let i = 0; i < 900; i++) {
      const g = [gauss(r), gauss(r), gauss(r)];
      dust.add([g[0] * 6, 6 + g[1] * 9, g[2] * 6], whiten(mix(tint, palette.nebB, 0.5), r() * 0.5), range(r, 0.1, 0.5), range(r, 0.05, 0.14), r());
    }

    // مواد
    this.axonMat = ribbonMaterial(shared, this.uniforms, {
      uHead: { value: -1 },
      uHeadW: { value: 0.3 },
      uTrailLen: { value: 3.2 },
      uTrailAmp: { value: 0.0 },
      uSparkAmp: { value: 1.25 },
      uPulseAmp: { value: 1 },
    });
    this.dendMat = ribbonMaterial(shared, this.uniforms, { uHeadW: { value: 0.22 }, uTailLen: { value: 0.95 }, uPulseAmp: { value: 0.8 } });
    const billMat = billboardMaterial(shared, this.uniforms);
    const pointMat = pointsMaterial(shared, this.uniforms);

    const dmesh = buildRibbons(dendRib, this.dendMat);
    dmesh.renderOrder = 31;
    const amesh = buildRibbons(axonRib, this.axonMat);
    amesh.renderOrder = 32;
    const bmesh = buildBillboards(bill, billMat);
    bmesh.renderOrder = 30;
    const bbm = buildBillboards(boutonBill, billMat);
    bbm.renderOrder = 33;
    const smesh = buildPoints(spec, pointMat);
    smesh.renderOrder = 34;
    const dustMesh = buildPoints(dust, pointMat);
    dustMesh.renderOrder = 29;
    this.dustPoints = dustMesh;

    // الجسم: حجم دخان
    const sg = quadGeometry();
    sg.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    sg.instanceCount = 1;
    const sm = this.somaMat as THREE.ShaderMaterial;
    (sm.uniforms.uColor.value as THREE.Color).setRGB(tint[0], tint[1], tint[2]);
    (sm.uniforms.uSpikeCol.value as THREE.Color).setRGB(palette.spark[0], palette.spark[1], palette.spark[2]);
    sm.uniforms.uRadius.value = rho;
    sm.uniforms.uSpike.value = 0;
    sm.uniforms.uHillock.value = 0;
    sm.uniforms.uIntegrate.value = 0;
    sm.uniforms.uSteps.value = this.steps;
    sm.uniforms.uSeed.value = (it.seed % 1000) / 1000;
    const soma = new THREE.Mesh(sg, sm);
    soma.frustumCulled = false;
    soma.renderOrder = 35;

    this.content.add(dustMesh, bmesh, dmesh, amesh, bbm, smesh, soma, dynMesh, pm);
    this.partAnchors = [
      { id: 'part:soma', text: T.parts.soma, pos: [0, 0, 0], radius: rho, kind: 'part' },
      { id: 'part:dend', text: T.parts.dend, pos: [-2.8, -3.6, 0.5], radius: 2, kind: 'part' },
      { id: 'part:axon', text: T.parts.axon, pos: [axon[Math.floor(axon.length * 0.5)][0] + 0.9, axon[Math.floor(axon.length * 0.5)][1], axon[Math.floor(axon.length * 0.5)][2]], radius: 2, kind: 'part' },
      { id: 'part:syn', text: T.parts.syn, pos: [E[0] + 1.7, E[1] + 2.6, E[2]], radius: 2, kind: 'part' },
    ];
    this.setDensity(this.density);
    this.t = 0.2;
    this.armed = true;
    this.lastNode = -1;
    this.arrived.clear();
    this.arrivedAt = [];
    this.spike.active = false;
    this.spike.progress = 0;
  }

  anchors(): Anchor[] {
    if (!this.landscape) return this.partAnchors;
    // العصبون ملفوف -90° على Z بالشاشة العريضة: الأسماء لازم تلفّ معه
    return this.partAnchors.map((a) => ({ ...a, pos: [a.pos[1], -a.pos[0], a.pos[2]] as V3 }));
  }

  private burst(b: Bouton, now: number, targetIdx: number): void {
    const P = this.particles;
    if (!P) return;
    const dir = norm([b.target[0] - b.pos[0], b.target[1] - b.pos[1], b.target[2] - b.pos[2]]);
    let spawned = 0;
    for (let i = 0; i < P.n && spawned < 14; i++) {
      if (P.life[i] > 0) continue;
      const spread = unitSphere(this.rand);
      const sp = range(this.rand, 0.7, 1.9);
      P.pos.set(b.pos, i * 3);
      P.vel[i * 3] = (dir[0] * 1.4 + spread[0] * 0.8) * sp;
      P.vel[i * 3 + 1] = (dir[1] * 1.4 + spread[1] * 0.8) * sp;
      P.vel[i * 3 + 2] = (dir[2] * 1.4 + spread[2] * 0.8) * sp;
      P.life[i] = range(this.rand, 0.9, 1.7);
      spawned++;
    }
    this.arrivedAt[targetIdx] = now;
  }

  update(ctx: FrameCtx): void {
    const sm = this.somaMat;
    if (!sm || !this.axonMat || !this.dendMat || !this.item) return;
    const cfgEvery = this.shared.uPulseSpeed.value; // مؤقتاً: سرعة التيار العامة
    const dt = Math.min(ctx.dt, 0.1);
    const settings = ctx.settings;
    const every = this.cycleEvery;
    const speed = 6.5 * cfgEvery;
    const tIn = 1.05;
    const tFire = tIn;
    const headTime = (this.totalArc + 1.5) / speed;
    const active = settings.current;
    if (this.fireRequest && active) {
      this.fireRequest = false;
      if (!this.spike.active) {
        this.t = Math.max(this.t, every - tIn * 0.55 - 0.001);
      }
    }
    this.fireRequest = false;
    if (active) this.t += dt;
    let integrate = 0;
    let spikeAmt = 0;
    let hill = 0;
    let head = -1;
    let trail = 0;
    const phase = this.t - (every - tIn - headTime - 1.2);
    // الدورة: صمت ← تكامل ← إطلاق ← انتشار ← استراحة
    const cyc = this.t % every;
    const tt = cyc - (every - (tIn + headTime + 1.2)); // 0 عند بداية التكامل
    void phase;
    if (active && tt >= 0) {
      integrate = smoothstep(0, tIn, tt) * (1 - smoothstep(tIn, tIn + 0.35, tt) * 0.4);
      if (tt >= tFire) {
        const ft = tt - tFire;
        hill = Math.exp(-ft / 0.28) * (ft > 0 ? 1 : 0);
        spikeAmt = Math.exp(-ft / 0.7);
        head = ft * speed;
        trail = 1;
        const cycle = Math.floor(this.t / every);
        if (!this.spike.active && this.firedCycle !== cycle) {
          this.firedCycle = cycle;
          this.spike.active = true;
          this.spike.fireCount++;
          this.lastNode = -1;
          this.arrived.clear();
          this.events.fire?.();
        }
      }
      if (tt > tFire + headTime) this.spike.active = false;
    } else {
      this.spike.active = false;
    }
    this.spike.integrate = integrate;
    this.spike.progress = head < 0 ? 0 : clamp(head / this.axonLen, 0, 1);
    // العقد
    if (head >= 0) {
      let passed = -1;
      for (let i = 0; i < this.nodeArcs.length; i++) if (head >= this.nodeArcs[i]) passed = i;
      if (passed > this.lastNode) {
        for (let i = this.lastNode + 1; i <= passed; i++) this.events.node?.(i, this.nodeArcs.length);
        this.lastNode = passed;
      }
      this.boutons.forEach((b, i) => {
        if (!this.arrived.has(i) && head >= b.arc) {
          this.arrived.add(i);
          this.events.arrive?.(i);
          const ti = Math.floor(i / 2);
          this.burst(b, ctx.time, i);
          void ti;
        }
      });
    }
    // مواد الشرائط
    this.axonMat.uniforms.uHead.value = settings.current ? head : -1;
    this.axonMat.uniforms.uTrailAmp.value = trail * 0.9 * (head > 0 ? 1 : 0);
    this.dendMat.uniforms.uPulseAmp.value = 0.55 + integrate * 2.2;
    // الجسم
    const su = sm.uniforms;
    su.uSpike.value = spikeAmt;
    su.uHillock.value = hill;
    su.uIntegrate.value = integrate;
    su.uSteps.value = this.steps;
    su.uColor.value.setRGB(...this.currentTint());
    su.uSpikeCol.value.setRGB(...this.palette.spark);
    // مصفوفة الدوران (شاشة ← خلية)
    this.updateRot(ctx.camera);
    // أزرار ووميض الأهداف
    const D = this.dynamic;
    if (D) {
      const attr = D.mesh.geometry.getAttribute('aCol') as THREE.InstancedBufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < D.count; i++) {
        let a = 0;
        const isTarget = i >= D.boutons;
        const bi = isTarget ? Math.min(D.boutons - 1, (i - D.boutons) * 2) : i;
        const at = this.arrivedAt[bi];
        if (at !== undefined && ctx.time >= at) {
          const age = ctx.time - at - (isTarget ? 0.35 : 0);
          if (age >= 0) a = Math.exp(-age / (isTarget ? 0.55 : 0.4)) * (isTarget ? 0.55 : 0.9);
        }
        arr[i * 4 + 3] = a;
      }
      attr.needsUpdate = true;
    }
    // جسيمات الناقل
    const P = this.particles;
    if (P) {
      let any = false;
      for (let i = 0; i < P.n; i++) {
        const life = P.life[i];
        if (life > 0) {
          any = true;
          P.life[i] = life - dt;
          P.pos[i * 3] += P.vel[i * 3] * dt;
          P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt;
          P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
          const k = clamp(P.life[i] / 1.4, 0, 1);
          const c = this.palette.spark;
          P.col[i * 4] = c[0];
          P.col[i * 4 + 1] = c[1];
          P.col[i * 4 + 2] = c[2];
          P.col[i * 4 + 3] = k * 0.9;
        } else if (P.col[i * 4 + 3] !== 0) {
          P.col[i * 4 + 3] = 0;
          any = true;
        }
      }
      if (any) {
        (P.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        (P.mesh.geometry.getAttribute('aCol') as THREE.BufferAttribute).needsUpdate = true;
      }
    }
  }

  cycleEvery = 3.4;

  private currentTint(): RGB {
    const it = this.item;
    const col = this.palette.lib[this.libId];
    if (!it) return col;
    return it.state === 'win' ? mix(col, this.palette.winner, 0.5) : it.state === 'refused' ? this.palette.refused : col;
  }

  private rotTmp = new THREE.Matrix4();
  private updateRot(camera: THREE.Camera): void {
    if (!this.somaMat) return;
    this.rotTmp.copy(camera.matrixWorldInverse).multiply(this.inner.matrixWorld);
    const e = this.rotTmp.elements;
    const s = Math.hypot(e[0], e[1], e[2]) || 1;
    const m = (this.somaMat.uniforms.uRot.value as THREE.Matrix3).set(e[0] / s, e[4] / s, e[8] / s, e[1] / s, e[5] / s, e[9] / s, e[2] / s, e[6] / s, e[10] / s);
    // شاشة ← خلية = منقول الدوران
    m.transpose();
  }

  setDensity(d: number): void {
    this.density = d;
    if (this.dustPoints) this.dustPoints.geometry.setDrawRange(0, Math.floor(this.dustPoints.geometry.getAttribute('position').count * Math.min(1, d)));
  }

  setPalette(p: Palette): void {
    this.palette = p;
    if (this.item) this.rebuild();
  }

  dispose(): void {
    disposeObject(this.group);
    this.somaMat?.dispose();
  }
}
