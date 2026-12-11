// مولّد البيانات المخترعة: بيكتب src/data/demo.json (npm run data:gen). مش جزء من التطبيق، ولا بينضم للحزمة.
// بعد المرحلة 2 التطبيق بيقرا الملف بس؛ هالمولّد لإعادة توليد النموذج لما تتغيّر الكتالوج.
import { T } from '../i18n/ar';
import { CATALOG, type LibraryDef } from '../settings/catalog';
import { layoutItems, STATE_RANK, type ItemState } from './model';
import { DATA_VERSION, type DataItem, type DataLibrary, type DataPath, type DataProduct, type DemoData } from './shape';
import { dist, hashStr, mulberry32, pick, range, type Rand } from './rng';

const SEED = 20261210;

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

function genItems(def: LibraryDef, isGeneral: boolean, count: number, rseed: number, productIds: string[]): DataItem[] {
  const r = mulberry32(rseed);
  const states: ItemState[] = [];
  for (let i = 0; i < count; i++) states.push(pickState(r, def.states));
  const order = states.map((s, i) => ({ i, k: STATE_RANK[s] + r() * 0.35 })).sort((a, b) => a.k - b.k);
  const rank = new Array<number>(count);
  order.forEach((o, idx) => (rank[o.i] = idx));
  const sources = isGeneral && def.generalSources ? def.generalSources : def.sources;
  const items: DataItem[] = [];
  for (let i = 0; i < count; i++) {
    const rk = count > 1 ? rank[i] / (count - 1) : 0;
    const num = 1 + Math.floor(r() * 1999);
    const usedBy: string[] = [];
    if (isGeneral && r() < 0.5) {
      const k = 1 + Math.floor(r() * 3);
      for (let t = 0; t < k; t++) usedBy.push(productIds[Math.floor(r() * productIds.length)]);
    }
    items.push({
      name: `${def.prefix} ${num}`,
      state: states[i],
      uses: Math.max(0, Math.round((1 - rk) ** 2 * 40 * (0.5 + r()))),
      rank: rank[i],
      source: pick(r, sources),
      addedBy: pick(r, T.agents),
      ties: [],
      usedBy: [...new Set(usedBy)],
    });
  }
  // روابط بين القطع القريبة مكانياً (نفس مواضع العرض)
  const pos = layoutItems(rseed, items.map((it) => (count > 1 ? it.rank / (count - 1) : 0)));
  for (let i = 0; i < count; i++) {
    const near = pos
      .map((p, j) => ({ j, d: j === i ? Infinity : dist(pos[i], p) }))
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

function genPaths(libs: DataLibrary[], productId: string, r: Rand): DataPath[] {
  const get = (id: string) => libs.find((l) => l.id === id);
  const hooks = get('hooks');
  const clips = get('clips');
  const endings = get('endings');
  const pv = get('productVideos');
  if (!hooks || !clips || !endings) return [];
  const used = new Set<string>();
  const pickFrom = (lib: DataLibrary, lo: number, hi: number) => {
    const n = lib.items.length;
    const cands = lib.items.map((it, i) => ({ it, i })).filter((c) => {
      const rk = n > 1 ? c.it.rank / (n - 1) : 0;
      return rk >= lo && rk <= hi && c.it.state !== 'refused' && !used.has(`${lib.id}:${c.i}`);
    });
    const c = cands.length ? cands[Math.floor(r() * cands.length)] : { i: Math.floor(r() * n) };
    used.add(`${lib.id}:${c.i}`);
    return { library: lib.id, item: c.i };
  };
  const mk = (id: string, name: string, win: boolean, lo: number, hi: number): DataPath => {
    const steps = [pickFrom(hooks, lo, hi), pickFrom(clips, lo, hi), pickFrom(clips, lo, hi)];
    if (pv) steps.push(pickFrom(pv, lo, hi));
    steps.push(pickFrom(endings, lo, hi));
    return { id, name, win, videos: win ? 6 + Math.floor(r() * 9) : 2 + Math.floor(r() * 4), steps };
  };
  return [mk(`${productId}-win`, T.pathNameWin, true, 0, 0.12), mk(`${productId}-test`, T.pathNameTest, false, 0.25, 0.55)];
}

export function generateDemoData(seed = SEED): DemoData {
  const defs = [CATALOG.general, ...CATALOG.products];
  const productIds = CATALOG.products.map((p) => p.id);
  const products: DataProduct[] = defs.map((pd, pi) => {
    const isGeneral = pi === 0;
    const pseed = hashStr(pd.id) ^ seed;
    const pr = mulberry32(pseed ^ 0x3c3c);
    const w = pd.weight ?? 1;
    const libs = CATALOG.libraries.filter((l) => (isGeneral ? l.scope !== 'product' : l.scope !== 'general'));
    const counts = libs.map((l) => {
      const [a, b] = isGeneral ? (l.generalCounts ?? l.counts) : l.counts;
      return Math.max(6, Math.round(range(pr, a, b) * (isGeneral ? 1 : w)));
    });
    const libraries: DataLibrary[] = libs.map((l, ri) => ({ id: l.id, items: genItems(l, isGeneral, counts[ri], hashStr(`${pd.id}:${l.id}`) ^ seed, productIds) }));
    return { id: pd.id, libraries, paths: isGeneral ? [] : genPaths(libraries, pd.id, pr) };
  });
  return { version: DATA_VERSION, layoutSeed: seed, products };
}
