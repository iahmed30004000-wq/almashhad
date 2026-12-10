// عالم العرض: بيُبنى من ملف البيانات (demo.json، شكله بـ shape.ts) + مواضع مكانية ثابتة من البذرة.
// البيانات نفسها (أسماء، حالات، ترتيب، روابط، مسارات) ما بتتولّد هون: بتيجي من الملف.
// البنية: الكون ← عنقود منتج (+ عنقود «عام») ← مكتبة (منطقة مسمّاة) ← عنصر ← عصبون.
// قوائم المنتجات والمكتبات من catalog.json، مش من الكود.
import { CATALOG } from '../settings/catalog';
import demoJson from './demo.json';
import { validateData, type DemoData } from './shape';
import { clamp, dist, gauss, hashStr, int, mulberry32, range, unitSphere, type Rand, type V3 } from './rng';

export type ItemState = 'win' | 'test' | 'new' | 'planned' | 'tired' | 'refused' | 'ok';

export interface Item {
  id: number;
  lib: string; // نوع المكتبة (معرّف)
  productIndex: number; // فهرس المنتج بـ world.products
  regionIndex: number; // فهرس المكتبة جوّا المنتج
  name: string;
  state: ItemState;
  uses: number;
  rank: number; // 0 = الأفضل
  pos: V3; // بإحداثيات مستوى المكتبة
  size: number; // نصف قطر الجسم بوحدات مستوى المكتبة
  productName: string;
  source: string;
  addedBy: string;
  ties: number[]; // فهارس عناصر ثانية بنفس المكتبة
  usedBy: number[]; // فهارس منتجات استخدمت هالعنصر (للعام فقط) → خيط خفيف للمنتج
  seed: number;
}

/** مكتبة داخل منتج: منطقة مسمّاة بالعنقود. */
export interface Region {
  index: number;
  lib: string;
  name: string;
  productIndex: number;
  pos: V3; // بإحداثيات مستوى المنتج
  radius: number;
  items: Item[];
  seed: number;
}

export interface Product {
  index: number;
  id: string;
  name: string;
  isGeneral: boolean;
  color: string; // لون أولي من الفهرس (التبديل من الإعدادات)
  pos: V3; // بإحداثيات الكون
  radius: number;
  regions: Region[];
  paths: VideoPath[];
  count: number;
  links: { to: number; strength: number }[];
  seed: number;
}

/** مسار فيديو: هوك ← لقطات ← (فيديو منتج) ← نهاية. بيانات تجريبية بالمرحلة 1. */
export interface PathStep {
  region: number;
  item: number;
}
export interface VideoPath {
  id: string;
  name: string;
  productIndex: number;
  steps: PathStep[];
  win: boolean;
  /** أرقام مخترعة للعرض فقط */
  videos: number;
}

export interface World {
  products: Product[];
  decor: V3[]; // عقد زينة بعيدة (مش بيانات)
  decorEdges: [number, number][];
  edges: { a: number; b: number; w: number }[];
}

/** نصف قطر محتوى كل مستوى بوحدته المحلية. */
export const R_UNIVERSE = 9;
export const R_PRODUCT = 8;
export const R_REGION = 9;
export const R_NEURON = 2.2;

/** توزيع عضوي لنقاط داخل كتلة (فصوص) ثم تنافر خفيف. */
function scatterInBlob(r: Rand, n: number, radius: number, ranks: number[]): V3[] {
  const lumps: V3[] = [];
  const m = int(r, 2, 4);
  for (let i = 0; i < m; i++) {
    const u = unitSphere(r);
    const d = radius * range(r, 0.15, 0.5);
    lumps.push([u[0] * d, u[1] * d * 0.8, u[2] * d]);
  }
  const pts: V3[] = [];
  for (let i = 0; i < n; i++) {
    const l = lumps[Math.floor(r() * lumps.length)];
    const spread = radius * 0.34 * (0.35 + 0.95 * ranks[i]);
    let p: V3 = [l[0] + gauss(r) * spread, l[1] + gauss(r) * spread * 0.85, l[2] + gauss(r) * spread];
    const len = Math.hypot(p[0], p[1], p[2]);
    const lim = radius * 0.94;
    if (len > lim) p = [(p[0] / len) * lim, (p[1] / len) * lim, (p[2] / len) * lim];
    pts.push(p);
  }
  const minD = clamp((radius / Math.cbrt(Math.max(n, 8))) * 0.62, 0.35, 1.1);
  for (let it = 0; it < 6; it++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = pts[j][0] - pts[i][0];
        const dy = pts[j][1] - pts[i][1];
        const dz = pts[j][2] - pts[i][2];
        const d = Math.hypot(dx, dy, dz) || 1e-4;
        if (d < minD) {
          const push = ((minD - d) / d) * 0.5;
          pts[i][0] -= dx * push;
          pts[i][1] -= dy * push;
          pts[i][2] -= dz * push;
          pts[j][0] += dx * push;
          pts[j][1] += dy * push;
          pts[j][2] += dz * push;
        }
      }
    }
  }
  return pts;
}

/** مواضع القطع بمكتبة: ثابتة من البذرة والعدد والترتيب (نفس الدالة بالمولّد وبالعرض). */
export function layoutItems(rseed: number, ranks: number[]): V3[] {
  return scatterInBlob(mulberry32(rseed ^ 0xa5a5), ranks.length, R_REGION, ranks);
}

export const STATE_RANK: Record<ItemState, number> = { win: 0, test: 0.25, new: 0.4, ok: 0.5, planned: 0.6, tired: 0.9, refused: 1 };

/** مواضع مكتبات منتج: «التركيبات» بالمنتصف، والباقي حولها (أبعاد غير منتظمة). */
function layoutRegions(r: Rand, counts: number[], centerIdx: number): { pos: V3; radius: number }[] {
  const maxC = Math.max(...counts);
  const radii = counts.map((c) => 0.95 + 1.35 * Math.sqrt(c / maxC));
  const order = counts.map((_, i) => i).sort((a, b) => (a === centerIdx ? -1 : b === centerIdx ? 1 : counts[b] - counts[a]));
  const placed: { pos: V3; radius: number }[] = [];
  const result: { pos: V3; radius: number }[] = new Array(counts.length);
  for (const idx of order) {
    let best: V3 = [0, 0, 0];
    if (idx !== centerIdx) {
      let bestScore = -Infinity;
      for (let t = 0; t < 160; t++) {
        const u = unitSphere(r);
        const d = R_PRODUCT * 0.92 * Math.cbrt(0.35 + 0.65 * r());
        const p: V3 = [u[0] * d, u[1] * d * 0.7, u[2] * d];
        let minGap = Infinity;
        for (const o of placed) minGap = Math.min(minGap, dist(p, o.pos) - o.radius - radii[idx]);
        if (minGap > bestScore) {
          bestScore = minGap;
          best = p;
        }
      }
    }
    const item = { pos: best, radius: radii[idx] };
    placed.push(item);
    result[idx] = item;
  }
  return result;
}

function nearestEdges(points: V3[], extra: number, r: Rand): [number, number][] {
  const n = points.length;
  const edges = new Set<string>();
  const add = (a: number, b: number) => edges.add(a < b ? `${a}-${b}` : `${b}-${a}`);
  const inTree = new Array<boolean>(n).fill(false);
  inTree[0] = true;
  for (let c = 1; c < n; c++) {
    let bd = Infinity;
    let ba = 0;
    let bb = 0;
    for (let i = 0; i < n; i++) {
      if (!inTree[i]) continue;
      for (let j = 0; j < n; j++) {
        if (inTree[j]) continue;
        const d = dist(points[i], points[j]);
        if (d < bd) {
          bd = d;
          ba = i;
          bb = j;
        }
      }
    }
    inTree[bb] = true;
    add(ba, bb);
  }
  for (let e = 0; e < extra; e++) {
    const i = Math.floor(r() * n);
    const cand = points
      .map((p, j) => ({ j, d: j === i ? Infinity : dist(points[i], p) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    add(i, cand[Math.floor(r() * cand.length)].j);
  }
  return [...edges].map((s) => s.split('-').map(Number) as [number, number]);
}

/** خيوط بين مكتبات منتج: «التركيبات» (وسط المنتج) مربوطة بكل مكتبة + أطراف إضافية. */
export function regionEdges(p: Product): { a: number; b: number; w: number }[] {
  const r = mulberry32(p.seed ^ 0x9e3779b9);
  const out: { a: number; b: number; w: number }[] = [];
  const center = p.regions.findIndex((x) => x.lib === 'combos');
  const seen = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  if (center >= 0) {
    p.regions.forEach((_, i) => {
      if (i === center) return;
      out.push({ a: center, b: i, w: 1 });
      seen.add(key(center, i));
    });
  }
  for (const [a, b] of nearestEdges(p.regions.map((x) => x.pos), Math.max(2, Math.round(p.regions.length * 0.5)), r)) {
    if (seen.has(key(a, b))) continue;
    seen.add(key(a, b));
    out.push({ a, b, w: 0.55 });
  }
  return out;
}

export const DEMO = demoJson as unknown as DemoData;

/** layoutSeed غير layoutSeed الملف بيحرّك المواضع بس؛ روابط القطع (ties) محسوبة على مواضع بذرة الملف. */
export function buildWorld(data: DemoData = DEMO, layoutSeed: number = data.layoutSeed): World {
  const problems = validateData(data, { products: [CATALOG.general.id, ...CATALOG.products.map((p) => p.id)], libraries: CATALOG.libraries.map((l) => l.id) });
  if (problems.length) throw new Error(`ملف البيانات غلط: ${problems.slice(0, 5).join(' | ')}`);
  const seed = layoutSeed;
  const r = mulberry32(seed);
  const defs = [CATALOG.general, ...CATALOG.products];
  const productIndexById = new Map(defs.map((d, i) => [d.id, i]));
  const outerCount = defs.length - 1;
  const dirs: V3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < outerCount; i++) {
    const y = 1 - ((i + 0.5) / outerCount) * 2;
    const rad = Math.sqrt(1 - y * y);
    const th = i * golden + r() * 0.7;
    dirs.push([Math.cos(th) * rad, y * 0.85, Math.sin(th) * rad]);
  }
  let baseId = 0;
  const products: Product[] = defs.map((pd, pi) => {
    const isGeneral = pi === 0;
    const pseed = hashStr(pd.id) ^ seed;
    const dp = data.products.find((x) => x.id === pd.id) as DemoData['products'][number];
    const libDefs = dp.libraries.map((l) => CATALOG.libraries.find((x) => x.id === l.id) as (typeof CATALOG.libraries)[number]);
    const counts = dp.libraries.map((l) => l.items.length);
    const centerIdx = dp.libraries.findIndex((l) => l.id === 'combos');
    const layout = layoutRegions(mulberry32(pseed ^ 0x51), counts, centerIdx);
    const regions: Region[] = dp.libraries.map((dl, ri) => {
      const l = libDefs[ri];
      const rseed = hashStr(`${pd.id}:${l.id}`) ^ seed;
      const n = dl.items.length;
      const ranks = dl.items.map((it) => (n > 1 ? it.rank / (n - 1) : 0));
      const pos = layoutItems(rseed, ranks);
      const ir = mulberry32(rseed ^ 0x77);
      const items: Item[] = dl.items.map((di, i) => ({
        id: baseId + i,
        lib: l.id,
        productIndex: pi,
        regionIndex: ri,
        name: di.name,
        state: di.state,
        uses: di.uses,
        rank: ranks[i],
        pos: pos[i],
        size: 0.17 + 0.2 * (1 - ranks[i]) ** 1.3 + (di.state === 'win' ? 0.06 : 0),
        productName: pd.name,
        source: di.source,
        addedBy: di.addedBy,
        ties: di.ties,
        usedBy: di.usedBy.map((u) => productIndexById.get(u) as number),
        seed: Math.floor(ir() * 4294967295),
      }));
      baseId += n;
      return { index: ri, lib: l.id, name: l.name, productIndex: pi, pos: layout[ri].pos, radius: layout[ri].radius, items, seed: rseed };
    });
    const paths: VideoPath[] = dp.paths.map((pa) => ({
      id: pa.id,
      name: pa.name,
      productIndex: pi,
      win: pa.win,
      videos: pa.videos,
      steps: pa.steps.map((s) => ({ region: regions.findIndex((x) => x.lib === s.library), item: s.item })),
    }));
    let pos: V3 = [0, 0, 0];
    if (!isGeneral) {
      const d = range(r, 6.6, 9.6);
      pos = [dirs[pi - 1][0] * d, dirs[pi - 1][1] * d, dirs[pi - 1][2] * d];
    }
    const total = regions.reduce((a, c) => a + c.items.length, 0);
    return { index: pi, id: pd.id, name: pd.name, isGeneral, color: pd.color, pos, radius: 0.75 + 0.55 * Math.cbrt(total / 400), regions, paths, count: total, links: [], seed: pseed };
  });
  // خيوط الكون: «عام» بالمنتصف مربوط بكل منتج (سماكة حسب كم عنصر عام استُخدم فيه)، والمنتجات بجيرانها
  const general = products[0];
  const useCount = new Array<number>(products.length).fill(0);
  for (const reg of general.regions) for (const it of reg.items) for (const p of it.usedBy) useCount[p]++;
  const maxUse = Math.max(1, ...useCount);
  const pts = products.map((p) => p.pos);
  const edges: { a: number; b: number; w: number }[] = [];
  for (let i = 1; i < products.length; i++) edges.push({ a: 0, b: i, w: 0.55 + 0.45 * (useCount[i] / maxUse) });
  const seen = new Set<string>();
  for (let i = 1; i < products.length; i++) {
    const near = pts
      .map((p, j) => ({ j, d: j === i || j === 0 ? Infinity : dist(pts[i], p) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    for (const n of near) {
      const key = i < n.j ? `${i}-${n.j}` : `${n.j}-${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a: i, b: n.j, w: 0.4 });
    }
  }
  for (const e of edges) {
    products[e.a].links.push({ to: e.b, strength: e.w });
    products[e.b].links.push({ to: e.a, strength: e.w });
  }
  const decor: V3[] = [];
  for (let i = 0; i < 70; i++) {
    const u = unitSphere(r);
    const d = range(r, 14, 38);
    decor.push([u[0] * d, u[1] * d * 0.8, u[2] * d]);
  }
  const decorEdges = nearestEdges(decor, 40, r);
  return { products, decor, decorEdges, edges };
}

/** نسب التكبير بين المستويات. */
export const productZoom = (p: Product): number => R_PRODUCT / p.radius;
export const regionZoom = (c: Region): number => R_REGION / c.radius;
export const itemZoom = (it: Item): number => R_NEURON / it.size;
