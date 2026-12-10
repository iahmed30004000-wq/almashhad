import * as THREE from 'three';
import { gauss, mulberry32, range, type V3 } from '../../data/rng';
import { libIndex } from '../../settings/catalog';
import { productZoom, R_REGION, type World } from '../../data/model';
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
import { mix, whiten, type Palette, type RGB } from '../palette';
import { addFilament } from './filaments';
import { shuffleTriples, type Anchor, type FrameCtx, type Layer, type LayerDeps } from './layer';

/** المستوى 0: الكون. عقد المكتبات، خيوطها، غبار، وضباب بعيد. */
export class UniverseLayer implements Layer {
  readonly level = 0;
  readonly group = new THREE.Group();
  readonly uniforms = createLayerUniforms();
  private shared: Shared;
  private palette: Palette;
  private world: World;
  private content = new THREE.Group();
  private dustPoints: THREE.Points[] = [];
  private starPoints: THREE.Points[] = [];
  private densityNow = 1;
  private pointMat!: THREE.ShaderMaterial;
  private ribbonMat!: THREE.ShaderMaterial;
  private billMat!: THREE.ShaderMaterial;

  constructor(world: World, deps: LayerDeps) {
    this.world = world;
    this.shared = deps.shared;
    this.palette = deps.palette;
    this.group.add(this.content);
    this.uniforms.uFocusR.value = 9;
    this.build();
  }

  private build(): void {
    const { world, shared, palette } = this;
    this.pointMat = pointsMaterial(shared, this.uniforms);
    this.ribbonMat = ribbonMaterial(shared, this.uniforms);
    this.billMat = billboardMaterial(shared, this.uniforms);
    const r = mulberry32(7771);
    const bill = new BillboardBuf();
    const dust = new PointsBuf();
    const stars = new PointsBuf();
    const rib = new RibbonBuf();

    // ─ عقد المنتجات: كل منتج عنقود مجرّي، و«عام» هو القلب
    world.products.forEach((prod) => {
      const col = palette.product[prod.id];
      const z = productZoom(prod);
      const isCore = prod.isGeneral;
      const rad = prod.radius * (isCore ? 1.25 : 1);
      bill.add(prod.pos, col, isCore ? 0.36 : 0.26, rad * 6.2, 0, 0);
      bill.add(prod.pos, whiten(col, 0.45), 0.55, rad * 1.9, 0, 0);
      bill.add(prod.pos, whiten(col, 0.8), 0.75, rad * 0.62, 0, 0);
      for (let h = 0; h < 4; h++) {
        const o: V3 = [prod.pos[0] + gauss(r) * rad * 0.5, prod.pos[1] + gauss(r) * rad * 0.5, prod.pos[2] + gauss(r) * rad * 0.5];
        bill.add(o, mix(col, palette.nebB, 0.25), 0.13, rad * range(r, 5.5, 9), 1, r());
      }
      bill.add(prod.pos, whiten(col, 0.6), 0.22, rad * 4.2, 3, 0);
      // مكتبات المنتج بحجم مصغّر (نفس مواضع المستوى التالي) بألوان أنواعها
      for (const c of prod.regions) {
        const kind = palette.lib[c.lib];
        const li = libIndex(c.lib);
        const cp: V3 = [prod.pos[0] + c.pos[0] / z, prod.pos[1] + c.pos[1] / z, prod.pos[2] + c.pos[2] / z];
        bill.add(cp, whiten(kind, 0.25), 0.22, (c.radius / z) * 3.6, 0, 0, 0, li);
        const n = Math.min(60, Math.ceil(c.items.length / 3));
        for (let k = 0; k < n; k++) {
          const it = c.items[Math.floor(r() * c.items.length)];
          const winner = it.state === 'win';
          const sc = c.radius / R_REGION;
          stars.add(
            [prod.pos[0] + (c.pos[0] + it.pos[0] * sc) / z, prod.pos[1] + (c.pos[1] + it.pos[1] * sc) / z, prod.pos[2] + (c.pos[2] + it.pos[2] * sc) / z],
            winner ? palette.winner : whiten(kind, r() * 0.5),
            winner ? 1 : range(r, 0.5, 0.95),
            range(r, 0.05, 0.11) * (winner ? 1.5 : 1),
            r(),
            li,
            winner ? 0.6 : 0,
          );
        }
      }
      for (let k = 0; k < 140; k++) {
        const g = [gauss(r), gauss(r), gauss(r)];
        const d = rad * 2.1;
        stars.add([prod.pos[0] + g[0] * d, prod.pos[1] + g[1] * d * 0.8, prod.pos[2] + g[2] * d], whiten(col, r() * 0.6), range(r, 0.3, 0.8), range(r, 0.05, 0.12), r());
      }
    });

    // ─ الخيوط الرئيسية: «عام» ↔ المنتجات، والمنتجات بجيرانها
    const fil = (a: V3, b: V3, ca: RGB, cb: RGB, o: { width: number; bright: number; tendrils: number; dpu: number; trimA: number; trimB: number; pulse?: boolean; dustSize?: number; calm?: boolean }) =>
      addFilament({ r, ribbons: rib, dust, a, b, colA: ca, colB: cb, width: o.width, bright: o.bright, tendrils: o.tendrils, dustPerUnit: o.dpu, dustSize: o.dustSize ?? 0.1, trimA: o.trimA, trimB: o.trimB, pulse: o.pulse, wobble: o.calm ? 0.04 : 0.055, ctrl: o.calm ? 3 : 4 });
    for (const e of world.edges) {
      const A = world.products[e.a];
      const B = world.products[e.b];
      const core = e.a === 0;
      fil(A.pos, B.pos, palette.product[A.id], palette.product[B.id], {
        width: (core ? 0.07 : 0.05) * (0.7 + 0.5 * e.w),
        bright: core ? 0.7 + 0.35 * e.w : 0.7,
        tendrils: core ? 5 : 3,
        dpu: core ? 7 : 5,
        trimA: A.radius * 0.8,
        trimB: B.radius * 0.8,
      });
    }

    // ─ ضباب بعيد (زينة): عقد خافتة وخيوط رفيعة
    const decorCol = mix(palette.nebA, palette.nebB, 0.5);
    const decorRgb = whiten(decorCol, 0.4);
    world.decor.forEach((p, i) => {
      bill.add(p, decorRgb, 0.1 + 0.08 * r(), range(r, 1.2, 2.6), 0, r());
      if (i % 4 === 0) bill.add(p, decorCol, 0.07, range(r, 5, 9), 1, r());
      const n = 6 + Math.floor(r() * 10);
      for (let k = 0; k < n; k++) stars.add([p[0] + gauss(r) * 0.8, p[1] + gauss(r) * 0.8, p[2] + gauss(r) * 0.8], decorRgb, range(r, 0.2, 0.55), range(r, 0.05, 0.1), r());
    });
    for (const [a, b] of world.decorEdges) {
      fil(world.decor[a], world.decor[b], decorRgb, decorRgb, { width: 0.02, bright: 0.13, tendrils: 0, dpu: 0.9, trimA: 0.2, trimB: 0.2, dustSize: 0.07, calm: true });
    }

    // الغبار يخلط عشان نقدر نقصّ الكثافة
    const dustShuffled = { pos: dust.pos, col: dust.col, info: dust.info };
    shuffleTriples([{ arr: dustShuffled.pos, stride: 3 }, { arr: dustShuffled.col, stride: 4 }, { arr: dustShuffled.info, stride: 4 }], dust.count, r);
    shuffleTriples([{ arr: stars.pos, stride: 3 }, { arr: stars.col, stride: 4 }, { arr: stars.info, stride: 4 }], stars.count, r);

    const billMesh = buildBillboards(bill, this.billMat);
    billMesh.renderOrder = 1;
    const ribMesh = buildRibbons(rib, this.ribbonMat);
    ribMesh.renderOrder = 2;
    const dustMesh = buildPoints(dust, this.pointMat);
    dustMesh.renderOrder = 3;
    const starMesh = buildPoints(stars, this.pointMat);
    starMesh.renderOrder = 4;
    this.dustPoints = [dustMesh];
    this.starPoints = [starMesh];
    this.content.add(billMesh, ribMesh, dustMesh, starMesh);
    this.setDensity(this.densityNow);
  }

  anchors(): Anchor[] {
    return this.world.products.map((p, i) => ({
      id: `prod:${i}`,
      text: p.name,
      sub: `${p.count.toLocaleString('en-US')}`,
      pos: p.pos,
      radius: Math.max(p.radius * 2.6, 1.6),
      kind: 'product' as const,
      color: this.palette.productHex[p.id],
    }));
  }

  update(ctx: FrameCtx): void {
    this.shared.uPulseOn.value = ctx.settings.sparks ? 1 : 0;
  }

  setDensity(d: number): void {
    this.densityNow = d;
    for (const p of this.dustPoints) p.geometry.setDrawRange(0, Math.floor((p.geometry.getAttribute('position').count) * Math.min(1, d)));
    for (const p of this.starPoints) p.geometry.setDrawRange(0, Math.floor((p.geometry.getAttribute('position').count) * Math.min(1, d)));
  }

  setPalette(p: Palette): void {
    this.palette = p;
    disposeObject(this.content);
    this.content.clear();
    this.build();
  }

  dispose(): void {
    disposeObject(this.group);
  }
}
