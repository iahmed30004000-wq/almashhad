import { describe, expect, it } from 'vitest';
import { DEFS, DEF_BY_KEY, defaults } from '../src/settings/schema';
import { SettingsStore } from '../src/settings/store';
import { CATALOG } from '../src/settings/catalog';

function mem(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), raw: m };
}

describe('الإعدادات', () => {
  it('كل القيم الأولية صحيحة ضمن حدودها', () => {
    const d = defaults();
    for (const def of DEFS) {
      expect(d[def.key]).toBeDefined();
      if (def.kind === 'range') {
        expect(def.default).toBeGreaterThanOrEqual(def.min);
        expect(def.default).toBeLessThanOrEqual(def.max);
      }
      if (def.kind === 'select') expect(def.options.map((o) => o.value)).toContain(def.default);
      if (def.kind === 'color') expect(def.default).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(new Set(DEFS.map((x) => x.key)).size).toBe(DEFS.length);
  });

  it('كل منتج ومكتبة بالكتالوج إله لون وإعداد ظهور', () => {
    for (const l of CATALOG.libraries) {
      expect(DEF_BY_KEY.has(`color.lib.${l.id}`)).toBe(true);
      expect(DEF_BY_KEY.has(`lib.${l.id}.visible`)).toBe(true);
    }
    for (const p of [CATALOG.general, ...CATALOG.products]) expect(DEF_BY_KEY.has(`color.product.${p.id}`)).toBe(true);
  });

  it('الصوت مطفي بالبداية', () => {
    expect(new SettingsStore(null).bool('sound.on')).toBe(false);
  });

  it('بيحفظ الفرق بس، وبيرجّع القيم الأصلية', () => {
    const st = mem();
    const s = new SettingsStore(st);
    s.set('look.glow', 1.5);
    const saved = JSON.parse(st.raw.get('mashhad.settings.v1') ?? '{}');
    expect(saved).toEqual({ 'look.glow': 1.5 });
    s.reset(['look.glow']);
    expect(s.num('look.glow')).toBe(1);
  });

  it('بيرفض القيم التالفة من التخزين وبيقصّ الأرقام للحدود', () => {
    const st = mem({ 'mashhad.settings.v1': JSON.stringify({ 'look.glow': 999, 'color.winner': 'javascript:alert(1)', 'quality.mode': 'turbo', 'motion.reduce': 'yes' }) });
    const s = new SettingsStore(st);
    expect(s.num('look.glow')).toBe(2);
    expect(s.str('color.winner')).toBe('#ffd27a');
    expect(s.str('quality.mode')).toBe('auto');
    expect(s.bool('motion.reduce')).toBe(false);
    const broken = new SettingsStore(mem({ 'mashhad.settings.v1': '{not json' }));
    expect(broken.num('look.glow')).toBe(1);
  });

  it('الصوت ما بينحفظ: بيبدأ مطفي بعد كل فتحة', () => {
    const st = mem();
    const s = new SettingsStore(st);
    s.set('sound.on', true);
    s.set('look.labels', false);
    expect(JSON.parse(st.raw.get('mashhad.settings.v1') as string)['sound.on']).toBeUndefined();
    expect(new SettingsStore(st).bool('sound.on')).toBe(false);
    const forced = new SettingsStore(mem({ 'mashhad.settings.v1': JSON.stringify({ 'sound.on': true }) }));
    expect(forced.bool('sound.on')).toBe(false);
  });

  it('بيبلّغ المشتركين عند التغيير', () => {
    const s = new SettingsStore(null);
    const seen: string[] = [];
    const off = s.subscribe((k) => seen.push(k));
    s.set('look.labels', false);
    off();
    s.set('look.labels', true);
    expect(seen).toEqual(['look.labels']);
  });
});
