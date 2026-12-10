import * as THREE from 'three';
import { regionEdges, R_REGION, type Product, type World } from '../../data/model';
import { catmull, polylineLength } from '../../data/curves';
import { libIndex } from '../../settings/catalog';
import { gauss, mulberry32, range, unitSphere, type V3 } from '../../data/rng';
import {
  BillboardBuf,
  PointsBuf,
  RibbonBuf,
  billboardMaterial,
  buildBillboards,
  buildPoints,
  buildRibbons,
  createLayerUniforms,
  disposeObject,
  pointsMaterial,
  ribbonMaterial,
  type Shared,
} from '../gl';
import { mix, rgbToHex, whiten, type Palette } from '../palette';
import { T } from '../../i18n/ar';
import { addFilament } from './filaments';
import { shuffleTriples, type Anchor, type FrameCtx, type Layer, type LayerDeps } from './layer';

/** المستوى 1: عنقود منتج واحد — مكتبات المنتج مناطق مسمّاة، «التركيبات» بالقلب وخيوطها لكل مكتبة. */
export class ProductLayer implements Layer {
  readonly level = 1;
  readonly group = new THREE.Group();
  readonly uniforms = createLayerUniforms();
  private shared: Shared;
  private palette: Palette;
  private prod: Product | null = null;
  private world: World;
  private content = new THREE.Group();
  private points: THREE.Points[] = [];
  private density = 1;
  private pathGroup = new THREE.Group();
  private pathMats: THREE.ShaderMaterial[] = [];
  private haloMeshes: THREE.Object3D[] = [];
  private pathAnchors: Anchor[] = [];
  private selectedPath = -1;
  private pathsOn = true;

  constructor(world: World, deps: LayerDeps) {
    this.world = world;
    this.shared = deps.shared;
    this.palette = deps.palette;
    this.group.add(this.content);
    this.group.add(this.pathGroup);
    this.uniforms.uFocusR.value = 6;
  }

  get product(): Product | null {
    return this.prod;
  }

  setProduct(p: Product | null): void {
    if (this.prod === p) return;
    this.prod = p;
    this.rebuild();
  }

  private rebuild(): void {
    disposeObject(this.content);
    this.content.clear();
    disposeObject(this.pathGroup);
    this.pathGroup.clear();
    this.pathMats = [];
    this.haloMeshes = [];
    this.pathAnchors = [];
    this.points = [];
    const prod = this.prod;
    if (!prod) return;
    const { shared, palette } = this;
    const pcol = palette.product[prod.id];
    const r = mulberry32(prod.seed ^ 0xabc);
    const bill = new BillboardBuf();
    const dust = new PointsBuf();
    const stars = new PointsBuf();
    const rib = new RibbonBuf();
    for (const c of prod.regions) {
      const col = palette.lib[c.lib];
      const li = libIndex(c.lib);
      const k = c.radius / R_REGION;
      const cc = whiten(col, 0.15);
      bill.add(c.pos, col, 0.24, c.radius * 3.1, 0, 0, 0, li);
      bill.add(c.pos, whiten(col, 0.4), 0.4, c.radius * 1.35, 0, 0, 0, li);
      bill.add(c.pos, whiten(col, 0.8), 0.45, c.radius * 0.36, 0, 0, 0, li);
      bill.add(c.pos, mix(col, palette.nebB, 0.3), 0.12, c.radius * 3.4, 1, r(), 0, li);
      // غشاء رقيق بيحدد حدود المكتبة (نقاط على كرة)
      for (let i = 0; i < 70; i++) {
        const u = unitSphere(r);
        dust.add([c.pos[0] + u[0] * c.radius * 1.12, c.pos[1] + u[1] * c.radius * 1.12, c.pos[2] + u[2] * c.radius * 1.12], whiten(col, 0.3), range(r, 0.25, 0.6), range(r, 0.05, 0.1), r(), li);
      }
      for (const it of c.items) {
        const win = it.state === 'win';
        const refused = it.state === 'refused';
        const p: V3 = [c.pos[0] + it.pos[0] * k, c.pos[1] + it.pos[1] * k, c.pos[2] + it.pos[2] * k];
        const base = refused ? palette.refused : win ? palette.winner : whiten(col, r() * 0.45 + (1 - it.rank) * 0.25);
        stars.add(p, base, win ? 1 : 0.5 + 0.45 * (1 - it.rank), (0.2 + it.size * 0.9) * (win ? 1.5 : 1), r(), li, win ? 0.7 : 0);
      }
      const nd = Math.floor(c.items.length * 6);
      for (let i = 0; i < nd; i++) {
        const g = [gauss(r), gauss(r), gauss(r)];
        dust.add([c.pos[0] + g[0] * c.radius * 0.7, c.pos[1] + g[1] * c.radius * 0.6, c.pos[2] + g[2] * c.radius * 0.7], cc, range(r, 0.15, 0.5), range(r, 0.04, 0.09), r(), li);
      }
    }
    for (const e of regionEdges(prod)) {
      const A = prod.regions[e.a];
      const B = prod.regions[e.b];
      addFilament({ r, ribbons: rib, dust, a: A.pos, b: B.pos, colA: palette.lib[A.lib], colB: palette.lib[B.lib], width: 0.04 + 0.025 * e.w, bright: 0.55 + 0.4 * e.w, tendrils: e.w > 0.9 ? 3 : 2, dustPerUnit: 5, dustSize: 0.1, trimA: A.radius * 0.85, trimB: B.radius * 0.85, libs: [libIndex(A.lib), libIndex(B.lib)] });
    }
    // خيوط طالعة نحو المنتجات المجاورة (تلميح للمستوى الأعلى)
    for (const l of prod.links) {
      const other = this.world.products[l.to];
      const a = prod.regions[Math.floor(r() * prod.regions.length)];
      const dx = other.pos[0] - prod.pos[0];
      const dy = other.pos[1] - prod.pos[1];
      const dz = other.pos[2] - prod.pos[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      const end: V3 = [(dx / dl) * 13, (dy / dl) * 9, (dz / dl) * 13];
      addFilament({ r, ribbons: rib, dust, a: a.pos, b: end, colA: palette.lib[a.lib], colB: palette.product[other.id], width: 0.03, bright: 0.38, tendrils: 1, dustPerUnit: 2.5, dustSize: 0.08, trimA: a.radius * 0.9, trimB: 0 });
    }
    void pcol;
    this.buildPaths(prod);
    shuffleTriples([{ arr: dust.pos, stride: 3 }, { arr: dust.col, stride: 4 }, { arr: dust.info, stride: 4 }], dust.count, r);
    const pm = pointsMaterial(shared, this.uniforms);
    const bm = billboardMaterial(shared, this.uniforms);
    const rm = ribbonMaterial(shared, this.uniforms);
    const bb = buildBillboards(bill, bm);
    bb.renderOrder = 11;
    const rr = buildRibbons(rib, rm);
    rr.renderOrder = 12;
    const dd = buildPoints(dust, pm);
    dd.renderOrder = 13;
    const ss = buildPoints(stars, pm);
    ss.renderOrder = 14;
    this.points = [dd];
    this.content.add(bb, rr, dd, ss);
    this.setDensity(this.density);
  }

  /** مسارات الفيديو: تيار عصبي يمر بعناصر الهوك واللقطات والنهاية — ذهبي للرابح. */
  private buildPaths(prod: Product): void {
    const { shared, palette } = this;
    prod.paths.forEach((path, pi) => {
      const col = path.win ? palette.winner : palette.path;
      const pts: V3[] = path.steps.map((st) => {
        const reg = prod.regions[st.region];
        const it = reg.items[st.item];
        const k = reg.radius / R_REGION;
        return [reg.pos[0] + it.pos[0] * k, reg.pos[1] + it.pos[1] * k, reg.pos[2] + it.pos[2] * k];
      });
      const curve = catmull(pts, 14);
      const total = polylineLength(curve);
      const rib = new RibbonBuf();
      rib.line(curve, path.win ? 0.075 : 0.055, col, path.win ? 0.6 : 0.4, { speed: 0, period: 0 });
      rib.line(curve, (t) => 0.04 + 0.012 * Math.sin(t * Math.PI), col, 0.95, { speed: path.win ? 3.4 : 2.6, period: total + 3, phase: pi * 0.37 });
      rib.line(curve, 0.02, [1, 1, 1], 0.5, { speed: path.win ? 3.4 : 2.6, period: total + 3, phase: pi * 0.37 });
      const mat = ribbonMaterial(shared, this.uniforms, { uTailLen: { value: path.win ? 3.4 : 2.6 }, uHeadW: { value: 0.28 }, uPulseAmp: { value: 1.15 } });
      this.pathMats.push(mat);
      const mesh = buildRibbons(rib, mat);
      mesh.renderOrder = 15;
      const bill = new BillboardBuf();
      pts.forEach((p, i) => {
        bill.add(p, col, 0.55, 0.85, 0, 0);
        bill.add(p, [1, 1, 1], 0.55, 0.28, 0, 0);
        if (path.win) bill.add(p, col, 0.35, 1.6, 3, 0);
        void i;
      });
      const bm = buildBillboards(bill, billboardMaterial(shared, this.uniforms));
      bm.renderOrder = 16;
      const grp = new THREE.Group();
      grp.add(mesh, bm);
      // هالة عريضة بتظهر لما المسار يتحدد
      const hal = new RibbonBuf();
      hal.line(curve, 0.22, col, 0.28, { speed: 0, period: 0 });
      const halMesh = buildRibbons(hal, ribbonMaterial(shared, this.uniforms, {}));
      halMesh.renderOrder = 14;
      halMesh.visible = false;
      this.haloMeshes.push(halMesh);
      grp.add(halMesh);
      this.pathGroup.add(grp);
      const mid = pts[Math.floor(pts.length / 2)];
      this.pathAnchors.push({ id: `path:${pi}`, text: `${path.name}${path.win ? ' ★' : ''}`, sub: path.win ? T.goldCurrent : T.trialShort, pos: [mid[0], mid[1] + 0.9, mid[2]], radius: 1.0, kind: 'path', color: rgbToHex(col) });
    });
    this.pathGroup.visible = this.pathsOn;
    this.applySelection();
  }

  setPathsVisible(v: boolean): void {
    this.pathsOn = v;
    this.pathGroup.visible = v;
  }

  setSelectedPath(i: number): void {
    this.selectedPath = i;
    this.applySelection();
  }

  private applySelection(): void {
    this.pathMats.forEach((m, i) => {
      const sel = this.selectedPath === i;
      m.uniforms.uPulseAmp.value = sel ? 1.9 : this.selectedPath >= 0 ? 0.7 : 1.15;
      const h = this.haloMeshes[i];
      if (h) h.visible = sel;
    });
  }

  anchors(): Anchor[] {
    const prod = this.prod;
    if (!prod) return [];
    const regs: Anchor[] = prod.regions.map((c, i) => ({ id: `reg:${i}`, text: c.name, sub: String(c.items.length), pos: c.pos, radius: Math.max(c.radius * 1.15, 1.1), kind: 'region' as const, color: this.palette.libHex[c.lib] }));
    return this.pathsOn ? [...regs, ...this.pathAnchors] : regs;
  }

  update(_ctx: FrameCtx): void {
    /* ثابتة: الحياة كلها بالشيدر */
  }

  setDensity(d: number): void {
    this.density = d;
    for (const p of this.points) p.geometry.setDrawRange(0, Math.floor(p.geometry.getAttribute('position').count * Math.min(1, d)));
  }

  setPalette(p: Palette): void {
    this.palette = p;
    this.rebuild();
  }

  dispose(): void {
    disposeObject(this.group);
  }
}
