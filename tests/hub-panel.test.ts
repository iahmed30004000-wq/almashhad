// شاشة «من الميديا باير» (الموقع): كل حالة صادقة بكلمتها، الناقص «—» مش صفر، الحكم للعرض بس، ولا شي بيعلّق.
import { describe, expect, it } from 'vitest';
import { T } from '../src/i18n/ar';
import { cell, dayOf, lineOf, ltr, mergeMore, noteOf, viewOf, type HubRow } from '../src/ui/hubPanel';

describe('viewOf: حالة الشاشة من رد الباب', () => {
  it('ما انربط لسا، والمفتاح اللي ما بينفتح بكلمته', () => {
    const v = viewOf('videos', 200, { linked: false });
    expect(v).toEqual({ kind: 'unlinked', unreadable: false });
    expect(noteOf(v)).toBe(T.hub.unlinked);
    const u = viewOf('videos', 200, { linked: false, reason: 'key_unreadable' });
    expect(noteOf(u)).toBe(T.hub.keyUnreadable);
  });

  it('«ما نزل» (404) غير «لسا ما انبنى» (501) وكلاهما مش عطل', () => {
    const a = viewOf('results', 200, { linked: true, available: false, reason: 'not_ready' });
    const b = viewOf('results', 200, { linked: true, available: false, reason: 'not_built' });
    expect(a).toEqual({ kind: 'absent', reason: 'not_ready' });
    expect(b).toEqual({ kind: 'absent', reason: 'not_built' });
    expect(noteOf(a)).toBe(T.hub.notReady);
    expect(noteOf(b)).toBe(T.hub.notBuilt);
    expect(noteOf(a)).not.toBe(noteOf(b));
  });

  it('فاضي بكلمة، وبيانات بمؤشر «كمان» وعدّاد المشال', () => {
    expect(noteOf(viewOf('videos', 200, { linked: true, available: true, items: [] }))).toBe(T.hub.empty);
    const v = viewOf('videos', 200, { linked: true, available: true, items: [{ number: 'A_V001' }, null, 'x'], nextCursor: 'abc', skipped: 2 });
    expect(v).toMatchObject({ kind: 'data', nextCursor: 'abc', skipped: 2, displayOnly: false });
    expect(v.kind === 'data' && v.rows).toHaveLength(1);
    expect(viewOf('videos', 200, { items: [{ number: 'A' }], nextCursor: '' })).toMatchObject({ nextCursor: null });
  });

  it('نتائج التيست كلها «للعرض بس»', () => {
    expect(viewOf('results', 200, { items: [{ number: 'A' }] })).toMatchObject({ displayOnly: true });
  });

  it('الفشل بجملته: شبكة، جلسة منتهية، ممنوع، أكواد الميديا باير، وغير المعروف عام', () => {
    const msg = (s: number, b: unknown) => noteOf(viewOf('videos', s, b));
    expect(msg(0, null)).toBe(T.hub.errors.network);
    expect(msg(401, { error: 'unauthorized' })).toBe(T.hub.errors.signedOut);
    expect(msg(403, { error: 'forbidden' })).toBe(T.hub.errors.forbidden);
    expect(msg(502, { error: 'hub_denied' })).toBe(T.hub.errors.hub_denied);
    expect(msg(502, { error: 'hub_throttled' })).toBe(T.hub.errors.hub_throttled);
    expect(msg(502, { error: 'something_new' })).toBe(T.hub.errors.generic);
    expect(msg(500, null)).toBe(T.hub.errors.generic);
    expect(msg(200, { linked: true, available: true, items: 'x' })).toBe(T.hub.errors.generic); // رد 200 مش مفهوم
    expect(msg(200, null)).toBe(T.hub.errors.generic);
  });

  it('كل كود خطأ من الخادم عنده جملة', () => {
    for (const code of ['hub_denied', 'hub_throttled', 'hub_error', 'hub_unreachable', 'hub_private_address', 'hub_too_big', 'hub_bad_answer', 'hub_bad_url', 'bad_request']) expect(T.hub.errors[code], code).toBeTruthy();
  });
});

describe('«كمان»', () => {
  const data = (rows: HubRow[], nextCursor: string | null, skipped = 0) => ({ kind: 'data' as const, rows, nextCursor, skipped, displayOnly: false });

  it('الصفحة الجاية بتنضاف تحت، ومؤشرها هو الجديد', () => {
    const m = mergeMore(data([{ number: 'A' }], 'c1', 1), data([{ number: 'B' }], 'c2', 2));
    expect(m.view).toMatchObject({ kind: 'data', nextCursor: 'c2', skipped: 3 });
    expect(m.view.kind === 'data' && m.view.rows.map((r) => r.number)).toEqual(['A', 'B']);
    expect(m.under).toBeNull();
  });

  it('صفحة جاية فاضية = آخر القائمة: بلا «كمان» وبلا «فاضي»', () => {
    const m = mergeMore(data([{ number: 'A' }], 'c1'), viewOf('videos', 200, { linked: true, available: true, items: [] }));
    expect(m.view).toMatchObject({ kind: 'data', nextCursor: null });
    expect(m.under).toBeNull();
  });

  it('فشل: الصفوف ومؤشرها مكانهم (يجرّب كمان مرة) والسبب تحتهم بجملته', () => {
    const prev = data([{ number: 'A' }], 'c1');
    for (const [status, body, sentence] of [[0, null, T.hub.errors.network], [502, { error: 'hub_throttled' }, T.hub.errors.hub_throttled], [200, { linked: false }, T.hub.unlinked]] as const) {
      const m = mergeMore(prev, viewOf('videos', status, body));
      expect(m.view).toBe(prev);
      expect(m.under).toBe(sentence);
    }
  });
});

describe('الخلايا: الناقص «—»، الصفر الحقيقي صفر', () => {
  it('cell وdayOf', () => {
    expect(cell(null)).toBe('—');
    expect(cell(undefined)).toBe('—');
    expect(cell('')).toBe('—');
    expect(cell(0)).toBe('0');
    expect(dayOf(null)).toBe('—');
    expect(dayOf('2026-12-10T10:00:00Z')).toBe('2026-12-10');
    expect(dayOf('yesterday')).toBe('—');
  });

  it('قيمة عدائية: أحرف اتجاه وتحكم بتنشال، الطويل بينقص، المجهول من الجدول ما بيصير دالة', () => {
    const evil = `RDY\u202E01\u2069\u0000_V1`;
    expect(cell(evil)).toBe('RDY01_V1');
    expect(cell('x'.repeat(5000))).toHaveLength(64);
    expect(Array.from(cell('😀'.repeat(100)))).toHaveLength(64); // ما بيقطع نص حرف
    expect(cell('\u202E\u2069')).toBe('—');
    expect(cell({ a: 1 })).toBe('—');
    expect(cell(['a'])).toBe('—');
    expect(cell(Number.NaN)).toBe('—');
    expect(lineOf('videos', { number: evil, status: 'constructor' }).head).not.toMatch(/[\u202A-\u202E]|function/);
    expect(lineOf('results', { verdict: 'toString', country: '__proto__' }).head).toBe('— · — · __proto__ · toString');
    expect(noteOf(viewOf('videos', 502, { error: 'constructor' }))).toBe(T.hub.errors.generic);
  });

  it('سطر الفيديو: الحالة بكلمتها والتواريخ الناقصة «—»', () => {
    const l = lineOf('videos', { number: 'RDY01_V001', productCode: 'RDY01', status: 'winner', createdAt: '2026-12-01T10:00:00Z', updatedAt: null });
    expect(l.head).toBe(`${ltr('RDY01_V001')} · ${ltr('RDY01')} · ${T.hub.statuses.winner}`);
    expect(l.detail).toContain(ltr('2026-12-01'));
    expect(l.detail).toContain(`${T.hub.col.updated}: —`); // الناقص بلا عزل
  });

  it('سطر النتيجة: الحكم الناقص «—» والطلبات الصفر صفر والمجهول بيطلع زي ما هو', () => {
    const none = lineOf('results', { number: 'A_V001', productCode: 'A', country: 'SY', verdict: null, confirmedOrders: null, decidedOn: null, basis: null });
    expect(none.head).toBe(`${ltr('A_V001')} · ${ltr('A')} · ${T.hub.countries.SY} · —`);
    expect(none.detail).toBe(`${T.hub.col.orders}: — · ${T.hub.col.decided}: — · ${T.hub.col.basis}: —`);
    const zero = lineOf('results', { number: 'A_V001', productCode: 'A', country: 'JO', verdict: 'succeeded', confirmedOrders: 0, decidedOn: '2026-12-10', basis: 'owner_rule_v2' });
    expect(zero.head).toContain(T.hub.verdicts.succeeded);
    expect(zero.detail).toContain(`${T.hub.col.orders}: ${ltr('0')}`);
    expect(lineOf('results', { country: 'XX', verdict: 'future_value' }).head).toBe('— · — · XX · future_value');
    expect(ltr('—')).toBe('—');
  });
});
