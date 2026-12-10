import { describe, expect, it } from 'vitest';
import { SCALES, scaleSteps } from '../src/audio/scales';
import { DEFS } from '../src/settings/schema';

describe('audio scales', () => {
  it('كل سلّم بالإعدادات له تعريف', () => {
    const def = DEFS.find((d) => d.key === 'sound.scale');
    expect(def?.kind).toBe('select');
    if (def?.kind === 'select') for (const o of def.options) expect(SCALES[o.value]).toBeTruthy();
  });
  it('الدرجات تصاعدية وضمن الأوكتاف', () => {
    for (const s of Object.values(SCALES)) {
      for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
      expect(s[s.length - 1]).toBeLessThan(12);
    }
  });
  it('سلّم مجهول بيرجع للخماسي', () => {
    expect(scaleSteps('x')).toEqual(SCALES.pentatonic);
  });
});
