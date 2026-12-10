import { DEFS, DEF_BY_KEY, defaults, type Def, type Values } from './schema';

const STORAGE_KEY = 'mashhad.settings.v1';
/** إعدادات ما بتنحفظ بين الجلسات: الصوت لازم يبدأ مطفي ويتشغّل بلمسة وحدة */
const SESSION_ONLY = new Set(['sound.on']);

type Listener = (key: string, value: boolean | number | string) => void;

/** مخزن الإعدادات: قراءة، كتابة، حفظ بالجهاز، وإشعار للمشتركين. */
export class SettingsStore {
  private values: Values = defaults();
  private listeners = new Set<Listener>();
  private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;

  constructor(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = null) {
    this.storage = storage;
    this.load();
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Values;
      for (const [k, v] of Object.entries(saved)) {
        const def = DEF_BY_KEY.get(k);
        if (def && !SESSION_ONLY.has(k)) this.values[k] = coerce(def, v);
      }
    } catch {
      /* تخزين تالف: نبدأ من القيم الأولية */
    }
  }

  private save(): void {
    if (!this.storage) return;
    const diff: Values = {};
    for (const d of DEFS) if (!SESSION_ONLY.has(d.key) && this.values[d.key] !== d.default) diff[d.key] = this.values[d.key];
    try {
      if (Object.keys(diff).length === 0) this.storage.removeItem(STORAGE_KEY);
      else this.storage.setItem(STORAGE_KEY, JSON.stringify(diff));
    } catch {
      /* تخزين ممتلئ أو ممنوع: ما بنوقف الشغل */
    }
  }

  get<T extends boolean | number | string = number>(key: string): T {
    const v = this.values[key];
    if (v === undefined) throw new Error(`إعداد مجهول: ${key}`);
    return v as T;
  }
  num(key: string): number {
    return this.get<number>(key);
  }
  bool(key: string): boolean {
    return this.get<boolean>(key);
  }
  str(key: string): string {
    return this.get<string>(key);
  }

  set(key: string, value: boolean | number | string, persist = true): void {
    const def = DEF_BY_KEY.get(key);
    if (!def) throw new Error(`إعداد مجهول: ${key}`);
    const next = coerce(def, value);
    if (this.values[key] === next) return;
    this.values[key] = next;
    if (persist) this.save();
    for (const l of this.listeners) l(key, next);
  }

  reset(keys?: string[]): void {
    const list = keys ?? DEFS.map((d) => d.key);
    for (const k of list) {
      const d = DEF_BY_KEY.get(k);
      if (d) this.set(k, d.default, false);
    }
    this.save();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  snapshot(): Values {
    return { ...this.values };
  }
}

export function coerce(def: Def, v: unknown): boolean | number | string {
  switch (def.kind) {
    case 'bool':
      return typeof v === 'boolean' ? v : def.default;
    case 'range': {
      const n = typeof v === 'number' && Number.isFinite(v) ? v : def.default;
      return Math.min(def.max, Math.max(def.min, n));
    }
    case 'color':
      return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : def.default;
    case 'select':
      return typeof v === 'string' && def.options.some((o) => o.value === v) ? v : def.default;
  }
}
