import * as THREE from 'three';
import { organicPath } from '../../data/curves';
import { R_REGION, type Region, type Item, type ItemState, type World } from '../../data/model';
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
import { mix, whiten, type Palette } from '../palette';
import { T } from '../../i18n/ar';
import { shuffleTriples, type Anchor, type FrameCtx, type Layer, type LayerDeps } from './layer';

const STATE_CODE: Record<ItemState, number> = { ok: 0, win: 1, test: 2, new: 3, planned: 4, tired: 5, refused: 6 };

/** المستوى 2: مكتبة واحدة داخل منتج — العناصر كعصبونات صغيرة تربطها محاور تجري عليها الشرارات. */
export class RegionLayer implements Layer {
  readonly level = 2;
  readonly group = new THREE.Group();
  readonly uniforms = createLayerUniforms();
  private shared: Shared;
  private palette: Palette;
  private region: Region | null = null;
  private world: World;
  private content = new THREE.Group();
  private points: THREE.Points[] = [];
  private density = 1;
  private usedAnchors: Anchor[] = [];

  constructor(world: World, deps: LayerDeps) {
    this.world = world;
    this.shared = deps.shared;
    this.palette = deps.palette;
    this.group.add(this.content);
    this.uniforms.uFocusR.value = 2.4;
  }

  get current(): Region | null {
    return this.region;
  }

  setRegion(c: Region | null): void {
    if (this.region === c) return;
    this.region = c;
    this.rebuild();
  }

  private rebuild(): void {
    disposeObject(this.content);
    this.content.clear();
    this.points = [];
    const c = this.region;
    if (!c) return;
    const { shared, palette } = this;
    const col = palette.lib[c.lib];
    const r = mulberry32(c.seed ^ 0x77);
    const bill = new BillboardBuf();
    const dust = new PointsBuf();
    const rib = new RibbonBuf();
    const libIdx = -1;
    // ضباب عام خلف العنقود
    for (let i = 0; i < 5; i++) bill.add([gauss(r) * 2.2, gauss(r) * 1.8, gauss(r) * 2.2], mix(col, palette.nebB, 0.4), 0.07, range(r, 9, 15), 1, r());
    bill.add([0, 0, 0], col, 0.06, R_REGION * 2.2, 0, 0);

    for (const it of c.items) {
      const win = it.state === 'win';
      const st = STATE_CODE[it.state];
      const tint = it.state === 'refused' ? palette.refused : win ? mix(col, palette.winner, 0.55) : col;
      const sz = it.size * 3.5;
      bill.add(it.pos, whiten(tint, 0.1), 0.85 - it.rank * 0.35, sz, 2, r(), st, libIdx);
      if (win) bill.add(it.pos, palette.winner, 0.16, sz * 2.6, 0, 0);
      this.dendrites(rib, it, tint, r);
    }
    // محاور الربط: «استُخدمت معاً»
    for (const it of c.items) {
      if (it.state === 'refused') continue;
      for (const j of it.ties) {
        const to = c.items[j];
        if (!to || to.state === 'refused') continue;
        const gold = it.state === 'win' && to.state === 'win';
        const a = this.edge(it.pos, to.pos, it.size * 0.8);
        const b = this.edge(to.pos, it.pos, to.size * 0.8);
        const path = organicPath(a, b, r, 0.08, 3, 6);
        const color = gold ? palette.winner : mix(col, palette.nebB, 0.15);
        rib.line(path, (t) => 0.02 * (0.55 + 0.9 * Math.abs(2 * t - 1)), color, gold ? 0.8 : 0.42, { speed: range(r, 1.1, 2.1), period: range(r, 3.5, 6), phase: r() });
      }
    }
    // عناصر على مسارات فيديو (تيار ذهبي للرابح): هالة + وصلة بين عنصرين متتاليين بنفس المكتبة
    const prodOf = this.world.products[c.productIndex];
    for (const path of prodOf?.paths ?? []) {
      const col = path.win ? palette.winner : palette.path;
      let prev: V3 | null = null;
      for (const st of path.steps) {
        if (st.region !== c.index) {
          prev = null;
          continue;
        }
        const it = c.items[st.item];
        bill.add(it.pos, col, 0.5, it.size * 7, 0, 0);
        bill.add(it.pos, [1, 1, 1], 0.5, it.size * 2.2, 0, 0);
        if (path.win) bill.add(it.pos, col, 0.35, it.size * 11, 3, 0);
        if (prev) {
          const a = this.edge(prev, it.pos, 0.2);
          const b = this.edge(it.pos, prev, 0.2);
          rib.line(organicPath(a, b, r, 0.06, 3, 8), 0.05, col, 0.95, { speed: path.win ? 3.4 : 2.6, period: 5, phase: 0.1 });
        }
        prev = it.pos;
      }
    }
    // عنصر عام استخدمه منتج: خيط خفيف نحو المنتج (اسمه ظاهر بطرف الخيط)
    this.usedAnchors = [];
    const seenProd = new Map<number, V3>();
    for (const it of c.items) {
      for (const pi of it.usedBy) {
        const prod = this.world.products[pi];
        if (!prod) continue;
        let end = seenProd.get(pi);
        if (!end) {
          const u = unitSphere(mulberry32(prod.seed ^ 0x77));
          end = [u[0] * R_REGION * 1.28, u[1] * R_REGION * 0.9, u[2] * R_REGION * 1.28];
          seenProd.set(pi, end);
          const pc = palette.product[prod.id];
          bill.add(end, pc, 0.7, 1.4, 0, 0);
          bill.add(end, whiten(pc, 0.7), 0.7, 0.45, 0, 0);
          this.usedAnchors.push({ id: `used:${pi}`, text: prod.name, sub: T.usedByLabel, pos: end, radius: 1.2, kind: 'usedBy', color: palette.productHex[prod.id] });
        }
        const start = this.edge(it.pos, end, it.size * 0.8);
        rib.line(organicPath(start, end, r, 0.1, 4, 6), (t) => 0.014 * (1.1 - 0.5 * t), palette.product[prod.id], 0.32, { speed: range(r, 0.6, 1.1), period: 7, phase: r() });
      }
    }
    // غبار
    for (let i = 0; i < 700; i++) {
      const u = unitSphere(r);
      const d = R_REGION * 1.05 * Math.cbrt(r());
      dust.add([u[0] * d, u[1] * d * 0.85, u[2] * d], whiten(col, r() * 0.5), range(r, 0.08, 0.34), range(r, 0.05, 0.13), r());
    }
    shuffleTriples([{ arr: dust.pos, stride: 3 }, { arr: dust.col, stride: 4 }, { arr: dust.info, stride: 4 }], dust.count, r);
    const pm = pointsMaterial(shared, this.uniforms);
    const bm = billboardMaterial(shared, this.uniforms);
    const rm = ribbonMaterial(shared, this.uniforms);
    const bb = buildBillboards(bill, bm);
    bb.renderOrder = 21;
    const rr = buildRibbons(rib, rm);
    rr.renderOrder = 22;
    const dd = buildPoints(dust, pm);
    dd.renderOrder = 23;
    this.points = [dd];
    this.content.add(bb, rr, dd);
    this.setDensity(this.density);
  }

  private edge(a: V3, b: V3, rad: number): V3 {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return [a[0] + ((b[0] - a[0]) / d) * rad, a[1] + ((b[1] - a[1]) / d) * rad, a[2] + ((b[2] - a[2]) / d) * rad];
  }

  private dendrites(rib: RibbonBuf, it: Item, tint: [number, number, number], r: () => number): void {
    const n = 2 + Math.floor(r() * 2);
    const tired = it.state === 'tired';
    const bright = tired ? 0.16 : 0.3 + 0.22 * (1 - it.rank);
    for (let i = 0; i < n; i++) {
      const u = unitSphere(r);
      const L = it.size * range(r, 2.2, 3.8);
      const start: V3 = [it.pos[0] + u[0] * it.size * 0.6, it.pos[1] + u[1] * it.size * 0.6, it.pos[2] + u[2] * it.size * 0.6];
      const end: V3 = [it.pos[0] + u[0] * L, it.pos[1] + u[1] * L, it.pos[2] + u[2] * L];
      const path = organicPath(start, end, r, 0.28, 3, 4);
      rib.line(path, (t) => 0.011 * (1 - t * 0.7), tint, bright, { speed: -range(r, 0.8, 1.6), period: range(r, 2.5, 4), phase: r() });
      if (r() < 0.55) {
        const k = Math.floor(path.length * range(r, 0.45, 0.75));
        const base = path[k];
        const v = unitSphere(r);
        const e2: V3 = [base[0] + v[0] * L * 0.45, base[1] + v[1] * L * 0.45, base[2] + v[2] * L * 0.45];
        rib.line(organicPath(base, e2, r, 0.3, 3, 3), (t) => 0.008 * (1 - t * 0.7), tint, bright * 0.8, {});
      }
    }
  }

  anchors(): Anchor[] {
    const c = this.region;
    if (!c) return [];
    return [...c.items.map((it, i) => ({ id: `it:${i}`, text: it.name, sub: it.state, pos: it.pos, radius: Math.max(it.size * 2.1, 0.5), kind: 'item' as const, color: this.palette.libHex[c.lib], state: it.state })), ...this.usedAnchors];
  }

  update(_ctx: FrameCtx): void {
    /* الحياة بالشيدر */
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
