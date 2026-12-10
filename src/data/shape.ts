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

/** يرجّع قائمة أخطاء بالعربي (فاضية = سليم). */
export function validateData(d: unknown, ids: CatalogIds): string[] {
  const err: string[] = [];
  const o = d as Partial<DemoData> | null;
  if (!o || typeof o !== 'object') return ['الملف مش كائن'];
  if (o.version !== DATA_VERSION) err.push(`رقم الإصدار لازم ${DATA_VERSION}`);
  if (!isInt(o.layoutSeed)) err.push('layoutSeed لازم عدد صحيح');
  if (!Array.isArray(o.products)) return [...err, 'products لازم مصفوفة'];
  const seenP = new Set<string>();
  for (const p of o.products) {
    const pid = String(p?.id);
    if (!ids.products.includes(pid)) err.push(`منتج مجهول: ${pid}`);
    if (seenP.has(pid)) err.push(`منتج مكرر: ${pid}`);
    seenP.add(pid);
    const libs = new Map<string, DataItem[]>();
    for (const l of p.libraries ?? []) {
      if (!ids.libraries.includes(l.id)) err.push(`${pid}: مكتبة مجهولة ${l.id}`);
      if (libs.has(l.id)) err.push(`${pid}: مكتبة مكررة ${l.id}`);
      libs.set(l.id, l.items ?? []);
      const ranks = new Set<number>();
      (l.items ?? []).forEach((it, i) => {
        const at = `${pid}/${l.id}[${i}]`;
        if (typeof it.name !== 'string' || !it.name.trim()) err.push(`${at}: اسم فاضي`);
        if (!STATES.includes(it.state)) err.push(`${at}: حالة غلط ${String(it.state)}`);
        if (!isInt(it.uses)) err.push(`${at}: uses لازم عدد صحيح ≥ 0`);
        if (!isInt(it.rank) || it.rank >= l.items.length || ranks.has(it.rank)) err.push(`${at}: rank لازم يكون فريد من 0 إلى ${l.items.length - 1}`);
        else ranks.add(it.rank);
        if (!Array.isArray(it.ties) || it.ties.some((t) => !isInt(t) || t >= l.items.length || t === i)) err.push(`${at}: ties خارج المكتبة أو للقطعة نفسها`);
        if (!Array.isArray(it.usedBy) || it.usedBy.some((u) => !ids.products.includes(u))) err.push(`${at}: usedBy فيه منتج مجهول`);
      });
    }
    const pathIds = new Set<string>();
    for (const pa of p.paths ?? []) {
      if (pathIds.has(pa.id)) err.push(`${pid}: مسار مكرر ${pa.id}`);
      pathIds.add(pa.id);
      if (!isInt(pa.videos)) err.push(`${pid}/${pa.id}: videos لازم عدد صحيح`);
      if (!pa.steps?.length) err.push(`${pid}/${pa.id}: بدون خطوات`);
      for (const s of pa.steps ?? []) {
        const items = libs.get(s.library);
        if (!items) err.push(`${pid}/${pa.id}: مكتبة غير موجودة بالمنتج ${s.library}`);
        else if (!isInt(s.item) || s.item >= items.length) err.push(`${pid}/${pa.id}: قطعة غير موجودة ${s.library}[${s.item}]`);
      }
    }
  }
  for (const id of ids.products) if (!seenP.has(id)) err.push(`منتج ناقص بالبيانات: ${id}`);
  return err;
}
