// شكل ملف البيانات (demo.json). مكتوب بالتفصيل بـ docs/DATA-SHAPE.md.
// البيانات الحقيقية (مرحلة لاحقة) بتطلع من قاعدة البيانات بنفس الشكل، فالعرض ما بيتغيّر.
import type { ItemState } from './model';

export const DATA_VERSION = 1;
export const STATES: ItemState[] = ['win', 'test', 'new', 'planned', 'tired', 'refused', 'ok'];

export interface DataItem {
  /** الاسم الظاهر (مثلاً «هوك 1629») */
  name: string;
  state: ItemState;
  /** مرات الاستخدام */
  uses: number;
  /** الترتيب بالمكتبة: 0 = الأفضل، أرقام متتالية بدون تكرار */
  rank: number;
  source: string;
  addedBy: string;
  /** فهارس قطع ثانية بنفس المكتبة */
  ties: number[];
  /** معرّفات المنتجات اللي استخدمت القطعة (لقطع «عام» بس) */
  usedBy: string[];
}

export interface DataStep {
  /** معرّف المكتبة */
  library: string;
  /** فهرس القطعة بالمكتبة */
  item: number;
}

export interface DataPath {
  id: string;
  name: string;
  win: boolean;
  videos: number;
  steps: DataStep[];
}

export interface DataLibrary {
  /** معرّف من catalog.json */
  id: string;
  items: DataItem[];
}

export interface DataProduct {
  /** معرّف من catalog.json */
  id: string;
  libraries: DataLibrary[];
  paths: DataPath[];
}

export interface DemoData {
  version: number;
  /** بذرة الترتيب المكاني فقط (مواضع الكرات)، مش بيانات */
  layoutSeed: number;
  products: DataProduct[];
}

export interface CatalogIds {
  products: string[];
  libraries: string[];
}

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** يرجّع قائمة أخطاء بالعربي (فاضية = سليم). */
export function validateData(d: unknown, ids: CatalogIds): string[] {
  const err: string[] = [];
  const o = d as Partial<DemoData> | null;
  if (!o || typeof o !== 'object') return ['الملف مش كائن'];
  if (o.version !== DATA_VERSION) err.push(`رقم الإصدار لازم ${DATA_VERSION}`);
  if (!isInt(o.layoutSeed)) err.push('layoutSeed لازم عدد صحيح');
  if (!Array.isArray(o.products)) return [...err, 'products لازم مصفوفة'];
  const seenP = new Set<string>();
  for (const p of o.products as unknown[]) {
    if (!isObj(p)) {
      err.push('منتج مش كائن');
      continue;
    }
    const pid = String(p.id);
    if (!ids.products.includes(pid)) err.push(`منتج مجهول: ${pid}`);
    if (seenP.has(pid)) err.push(`منتج مكرر: ${pid}`);
    seenP.add(pid);
    if (!Array.isArray(p.libraries)) err.push(`${pid}: libraries لازم مصفوفة`);
    if (!Array.isArray(p.paths)) err.push(`${pid}: paths لازم مصفوفة`);
    const libs = new Map<string, number>();
    for (const l of Array.isArray(p.libraries) ? (p.libraries as unknown[]) : []) {
      if (!isObj(l) || !Array.isArray(l.items)) {
        err.push(`${pid}: مكتبة غلط الشكل`);
        continue;
      }
      const lid = String(l.id);
      if (!ids.libraries.includes(lid)) err.push(`${pid}: مكتبة مجهولة ${lid}`);
      if (libs.has(lid)) err.push(`${pid}: مكتبة مكررة ${lid}`);
      const n = l.items.length;
      libs.set(lid, n);
      const ranks = new Set<number>();
      (l.items as unknown[]).forEach((raw, i) => {
        const at = `${pid}/${lid}[${i}]`;
        if (!isObj(raw)) {
          err.push(`${at}: مش كائن`);
          return;
        }
        const it = raw as Partial<DataItem>;
        if (typeof it.name !== 'string' || !it.name.trim()) err.push(`${at}: اسم فاضي`);
        if (!STATES.includes(it.state as ItemState)) err.push(`${at}: حالة غلط ${String(it.state)}`);
        if (!isInt(it.uses)) err.push(`${at}: uses لازم عدد صحيح ≥ 0`);
        if (!isInt(it.rank) || it.rank >= n || ranks.has(it.rank)) err.push(`${at}: rank لازم يكون فريد من 0 إلى ${n - 1}`);
        else ranks.add(it.rank);
        if (!Array.isArray(it.ties) || it.ties.some((t) => !isInt(t) || t >= n || t === i)) err.push(`${at}: ties خارج المكتبة أو للقطعة نفسها`);
        if (!Array.isArray(it.usedBy) || it.usedBy.some((u) => !ids.products.includes(u))) err.push(`${at}: usedBy فيه منتج مجهول`);
      });
    }
    const pathIds = new Set<string>();
    for (const pa of Array.isArray(p.paths) ? (p.paths as unknown[]) : []) {
      if (!isObj(pa)) {
        err.push(`${pid}: مسار مش كائن`);
        continue;
      }
      const paid = String(pa.id);
      if (pathIds.has(paid)) err.push(`${pid}: مسار مكرر ${paid}`);
      pathIds.add(paid);
      if (!isInt(pa.videos)) err.push(`${pid}/${paid}: videos لازم عدد صحيح`);
      if (!Array.isArray(pa.steps) || !pa.steps.length) err.push(`${pid}/${paid}: بدون خطوات`);
      for (const s of Array.isArray(pa.steps) ? (pa.steps as unknown[]) : []) {
        const st = isObj(s) ? s : {};
        const n = libs.get(String(st.library));
        if (n === undefined) err.push(`${pid}/${paid}: مكتبة غير موجودة بالمنتج ${String(st.library)}`);
        else if (!isInt(st.item) || st.item >= n) err.push(`${pid}/${paid}: قطعة غير موجودة ${String(st.library)}[${String(st.item)}]`);
      }
    }
  }
  for (const id of ids.products) if (!seenP.has(id)) err.push(`منتج ناقص بالبيانات: ${id}`);
  return err;
}
