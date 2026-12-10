// قائمة المنتجات والمكتبات: بيانات (catalog.json) مش كود. هون بس قراءتها بشكل مُنمَّط.
import raw from '../data/catalog.json';

export interface LibraryDef {
  id: string;
  name: string;
  color: string;
  prefix: string;
  scope: 'product' | 'both' | 'general';
  counts: [number, number];
  generalCounts?: [number, number];
  states: Record<string, number>;
  sources: string[];
  generalSources?: string[];
}
export interface ProductDef {
  id: string;
  name: string;
  color: string;
  weight?: number;
}

export interface Catalog {
  general: ProductDef;
  products: ProductDef[];
  libraries: LibraryDef[];
}

export const CATALOG = raw as unknown as Catalog;

/** حد تقني لعدد أنواع المكتبات بالشيدر (مش قيمة عمل). */
export const MAX_LIBRARY_KINDS = 16;
if (CATALOG.libraries.length > MAX_LIBRARY_KINDS) throw new Error(`عدد المكتبات أكبر من ${MAX_LIBRARY_KINDS}`);

export const LIBRARY_IDS: string[] = CATALOG.libraries.map((l) => l.id);
export const libIndex = (id: string): number => LIBRARY_IDS.indexOf(id);
