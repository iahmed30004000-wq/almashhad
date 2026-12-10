// بيانات تجريبية مخترعة بالكامل (نموذج). ما في ولا اتصال بأي نظام. كل شي مولّد من بذرة ثابتة.
// البنية: الكون ← عنقود منتج (+ عنقود «عام») ← مكتبة (منطقة مسمّاة) ← عنصر ← عصبون.
// قوائم المنتجات والمكتبات من catalog.json، مش من الكود.
import { CATALOG, type LibraryDef } from '../settings/catalog';
import { clamp, dist, gauss, hashStr, int, mulberry32, pick, range, unitSphere, type Rand, type V3 } from './rng';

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

const STATE_RANK: Record<ItemState, number> = { win: 0, test: 0.25, new: 0.4, ok: 0.5, planned: 0.6, tired: 0.9, refused: 1 };
const AGENTS = ['وكيل التجميع', 'وكيل البحث', 'وكيل الكتابة', 'أحمد'];

function pickState(r: Rand, mix: Record<string, number>): ItemState {
  const entries = Object.entries(mix);
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let x = r() * total;
  for (const [s, w] of entries) {
    x -= w;
    if (x <= 0) return s as ItemState;
  }
  return entries[0][0] as ItemState;
}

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

function buildItems(def: LibraryDef, productIndex: number, productName: string, isGeneral: boolean, regionIndex: number, count: number, baseId: number, seed: number, productCount: number): Item[] {
  const r = mulberry32(seed);
  const states: ItemState[] = [];
  for (let i = 0; i < count; i++) states.push(pickState(r, def.states));
  const order = states.map((s, i) => ({ i, k: STATE_RANK[s] + r() * 0.35 })).sort((a, b) => a.k - b.k);
  const ranks: number[] = new Array<number>(count);
  order.forEach((o, idx) => (ranks[o.i] = count > 1 ? idx / (count - 1) : 0));
  const pos = scatterInBlob(r, count, R_REGION, ranks);
  const sources = isGeneral && def.generalSources ? def.generalSources : def.sources;
  const items: Item[] = [];
  for (let i = 0; i < count; i++) {
    const rk = ranks[i];
    const num = 1 + Math.floor(r() * 1999);
    const usedBy: number[] = [];
    if (isGeneral && r() < 0.5) {
      const k = 1 + Math.floor(r() * 3);
      for (let t = 0; t < k; t++) usedBy.push(1 + Math.floor(r() * productCount));
    }
    items.push({
      id: baseId + i,
      lib: def.id,
      productIndex,
      regionIndex,
      name: `${def.prefix} ${num}`,
      state: states[i],
      uses: Math.max(0, Math.round((1 - rk) ** 2 * 40 * (0.5 + r()))),
      rank: rk,
      pos: pos[i],
      size: 0.17 + 0.2 * (1 - rk) ** 1.3 + (states[i] === 'win' ? 0.06 : 0),
      productName,
      source: pick(r, sources),
      addedBy: pick(r, AGENTS),
      ties: [],
      usedBy: [...new Set(usedBy)],
      seed: Math.floor(r() * 4294967295),
    });
  }
  for (let i = 0; i < count; i++) {
    const near = items
      .map((o, j) => ({ j, d: j === i ? Infinity : dist(items[i].pos, o.pos) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    const k = 1 + Math.floor(r() * 2.4);
    const set = new Set<number>();
    for (let t = 0; t < k && t < near.length; t++) set.add(near[Math.floor(r() * Math.min(near.length, 4))].j);
    if (r() < 0.18 && count > 12) set.add(Math.floor(r() * count));
    set.delete(i);
    items[i].ties = [...set];
  }
  return items;
}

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

/** مسارين مخترعين لكل منتج: واحد رابح (هوك ← لقطتين ← نهاية) وواحد عادي قيد التجربة. */
function buildPaths(regions: Region[], productIndex: number, r: Rand): VideoPath[] {
  const by = (lib: string) => regions.findIndex((x) => x.lib === lib);
  const hooks = by('hooks');
  const clips = by('clips');
  const endings = by('endings');
  const pv = by('productVideos');
  if (hooks < 0 || clips < 0 || endings < 0) return [];
  const pickFrom = (ri: number, rankMin: number, rankMax: number, used: Set<string>): PathStep => {
    const items = regions[ri].items;
    const cands = items.map((it, i) => ({ it, i })).filter((c) => c.it.rank >= rankMin && c.it.rank <= rankMax && c.it.state !== 'refused' && !used.has(`${ri}:${c.i}`));
    const c = cands.length ? cands[Math.floor(r() * cands.length)] : { i: Math.floor(r() * items.length) };
    used.add(`${ri}:${c.i}`);
    return { region: ri, item: c.i };
  };
  const used = new Set<string>();
  const mk = (id: string, name: string, win: boolean, lo: number, hi: number): VideoPath => {
    const steps: PathStep[] = [pickFrom(hooks, lo, hi, used), pickFrom(clips, lo, hi, used), pickFrom(clips, lo, hi, used)];
    if (pv >= 0) steps.push(pickFrom(pv, lo, hi, used));
    steps.push(pickFrom(endings, lo, hi, used));
    return { id, name, productIndex, steps, win, videos: win ? 6 + Math.floor(r() * 9) : 2 + Math.floor(r() * 4) };
  };
  return [mk(`p${productIndex}-win`, 'المسار الرابح', true, 0, 0.12), mk(`p${productIndex}-test`, 'مسار قيد التجربة', false, 0.25, 0.55)];
}

export function buildWorld(seed = 20261210): World {
  const r = mulberry32(seed);
  const defs = [CATALOG.general, ...CATALOG.products];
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
    const pr = mulberry32(pseed ^ 0x3c3c);
    const w = pd.weight ?? 1;
    const libs = CATALOG.libraries.filter((l) => (isGeneral ? l.scope !== 'product' : l.scope !== 'general'));
    const counts = libs.map((l) => {
      const [a, b] = isGeneral ? (l.generalCounts ?? l.counts) : l.counts;
      return Math.max(6, Math.round(range(pr, a, b) * (isGeneral ? 1 : w)));
    });
    const centerIdx = libs.findIndex((l) => l.id === 'combos');
    const layout = layoutRegions(mulberry32(pseed ^ 0x51), counts, centerIdx);
    const regions: Region[] = libs.map((l, ri) => {
      const rseed = hashStr(`${pd.id}:${l.id}`) ^ seed;
      const items = buildItems(l, pi, pd.name, isGeneral, ri, counts[ri], baseId, rseed, outerCount);
      baseId += counts[ri];
      return { index: ri, lib: l.id, name: l.name, productIndex: pi, pos: layout[ri].pos, radius: layout[ri].radius, items, seed: rseed };
    });
    let pos: V3 = [0, 0, 0];
    if (!isGeneral) {
      const d = range(r, 6.6, 9.6);
      pos = [dirs[pi - 1][0] * d, dirs[pi - 1][1] * d, dirs[pi - 1][2] * d];
    }
    const total = regions.reduce((a, c) => a + c.items.length, 0);
    return { index: pi, id: pd.id, name: pd.name, isGeneral, color: pd.color, pos, radius: 0.75 + 0.55 * Math.cbrt(total / 400), regions, paths: isGeneral ? [] : buildPaths(regions, pi, pr), count: total, links: [], seed: pseed };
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
