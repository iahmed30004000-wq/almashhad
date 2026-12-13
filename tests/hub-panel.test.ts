// شاشة «من الميديا باير» (الموقع): بنك الفيديو بسطر لكل بلد، كل حالة صادقة بكلمتها، الناقص «—» مش صفر، الحكم للعرض بس، ولا شي بيعلّق.
import { describe, expect, it } from 'vitest';
import { T } from '../src/i18n/ar';
import { cell, dayOf, lineOf, ltr, mergeMore, noteOf, pullErrorWord, pullLines, pulledNote, viewOf, type HubCard, type HubCountry, type HubPull } from '../src/ui/hubPanel';

const COUNTRIES: HubCountry[] = [{ code: 'SY', name: 'سوريا' }, { code: 'JO', name: 'الأردن' }];
const okBody = (over: Record<string, unknown> = {}) => ({ linked: true, source: 'media_buyer', displayOnly: true, countries: COUNTRIES, products: ['RDY01'], pulls: [], items: [], nextCursor: null, ...over });

describe('viewOf: حالة الشاشة من رد /api/hub/bank', () => {
  it('ما انربط لسا (وما انسحب شي قبل)، والمفتاح اللي ما بينفتح بكلمته', () => {
    const v = viewOf(200, okBody({ linked: false }));
    expect(v).toEqual({ kind: 'unlinked', unreadable: false });
    expect(noteOf(v)).toBe(T.hub.unlinked);
    expect(noteOf(viewOf(200, okBody({ linked: false, reason: 'key_unreadable' })))).toBe(T.hub.keyUnreadable);
  });

  it('مش مربوط هلق بس في بيانات انسحبت قبل: بتنعرض (مش بتضيع)', () => {
    const v = viewOf(200, okBody({ linked: false, items: [{ number: 'A_V001' }] }));
    expect(v).toMatchObject({ kind: 'data', linked: false });
    const w = viewOf(200, okBody({ linked: false, pulls: [{ kind: 'videos', tried: true, ok: true }] }));
    expect(w).toMatchObject({ kind: 'data', linked: false }); // سحبنا قبل: مش «ما انربط لسا»
  });

  it('فاضي بكلمته: ما انسحب شي، أو الفلتر ما إلو فيديو', () => {
    const v = viewOf(200, okBody());
    expect(noteOf(v)).toBe(T.hub.emptyPull);
    expect(noteOf(v, true)).toBe(T.hub.emptyFilter);
    expect(noteOf(v)).not.toBe(noteOf(v, true));
  });

  it('بيانات بمؤشر «كمان»، والعناصر الغريبة بتنشال', () => {
    const v = viewOf(200, okBody({ items: [{ number: 'A_V001' }, null, 'x', ['a']], nextCursor: 'A_V001', products: ['RDY01', 7, ''] }));
    expect(v).toMatchObject({ kind: 'data', nextCursor: 'A_V001', products: ['RDY01'] });
    expect(v.kind === 'data' && v.cards).toHaveLength(1);
    expect(noteOf(v)).toBeNull();
    expect(viewOf(200, okBody({ nextCursor: '' }))).toMatchObject({ nextCursor: null });
  });

  it('الفشل بجملته: شبكة، جلسة منتهية، ممنوع، غير المعروف عام', () => {
    const msg = (s: number, b: unknown) => noteOf(viewOf(s, b));
    expect(msg(0, null)).toBe(T.hub.errors.network);
    expect(msg(401, { error: 'unauthorized' })).toBe(T.hub.errors.signedOut);
    expect(msg(403, { error: 'forbidden' })).toBe(T.hub.errors.forbidden);
    expect(msg(400, { error: 'bad_request' })).toBe(T.hub.errors.bad_request);
    expect(msg(502, { error: 'something_new' })).toBe(T.hub.errors.generic);
    expect(msg(500, null)).toBe(T.hub.errors.generic);
    expect(msg(200, { linked: true, items: 'x', countries: [] })).toBe(T.hub.errors.generic); // رد 200 مش مفهوم
    expect(msg(200, null)).toBe(T.hub.errors.generic);
    expect(msg(502, { error: 'constructor' })).toBe(T.hub.errors.generic);
  });

  it('كل كود خطأ من الخادم عنده جملة', () => {
    for (const code of ['hub_denied', 'hub_throttled', 'hub_error', 'hub_unreachable', 'hub_private_address', 'hub_too_big', 'hub_bad_answer', 'hub_bad_url', 'bad_request']) expect(T.hub.errors[code], code).toBeTruthy();
  });
});

describe('بطاقة الفيديو: سطر لكل بلد', () => {
  const card: HubCard = {
    number: 'RDY01_V001',
    productCode: 'RDY01',
    bankStatus: 'testing',
    countries: [
      { country: 'SY', name: 'سوريا', judged: true, verdict: 'succeeded', confirmedOrders: 14, decidedOn: '2026-12-10' },
      { country: 'JO', name: 'الأردن', judged: false },
    ],
  };

  it('بلد بحكمه، وبلد «ما انحكم بهالبلد» (ما بينخمّن ولا بينسخ من التاني)', () => {
    const l = lineOf(card);
    expect(l.head).toBe(`${ltr('RDY01_V001')} · ${ltr('RDY01')}`);
    expect(l.bank).toBe(`${T.hub.bankStatus}: ${T.hub.statuses.testing}`);
    expect(l.lines).toEqual([`سوريا: ${T.hub.verdicts.succeeded} · ${T.hub.col.orders}: ${ltr('14')} · ${T.hub.col.decided}: ${ltr('2026-12-10')}`, `الأردن: ${T.hub.notJudged}`]);
    expect(l.lines[1]).not.toContain(T.hub.verdicts.succeeded);
  });

  it('الناقص «—» والصفر الحقيقي صفر، والمجهول بيطلع زي ما هو', () => {
    const l = lineOf({ number: 'A_V001', productCode: 'A', bankStatus: null, countries: [{ country: 'SY', name: 'سوريا', judged: true, verdict: null, confirmedOrders: null, decidedOn: null }, { country: 'JO', name: 'الأردن', judged: true, verdict: 'failed', confirmedOrders: 0, decidedOn: '2026-12-10' }] });
    expect(l.bank).toBe(`${T.hub.bankStatus}: —`);
    expect(l.lines[0]).toBe(`سوريا: — · ${T.hub.col.orders}: — · ${T.hub.col.decided}: —`);
    expect(l.lines[1]).toContain(`${T.hub.col.orders}: ${ltr('0')}`);
    expect(lineOf({ bankStatus: 'future_status', countries: [{ country: 'EG', judged: true, verdict: 'future_value' }] }).lines[0]).toBe(`EG: future_value · ${T.hub.col.orders}: — · ${T.hub.col.decided}: —`);
    expect(lineOf({}).lines).toEqual([]);
  });
});

describe('آخر سحبة وسحبة هلق', () => {
  const pulls: HubPull[] = [
    { kind: 'videos', country: null, tried: true, ok: true, error: null, lastOkAt: '2026-12-14T10:00:00Z' },
    { kind: 'results', country: 'SY', tried: true, ok: true, error: 'partial', lastOkAt: '2026-12-14T10:00:00Z' },
    { kind: 'results', country: 'JO', tried: true, ok: false, error: 'not_built', lastOkAt: null },
  ];

  it('كل باب بيومه؛ اللي ما انسحب «—»؛ الناقصة والفاشلة بكلمتها', () => {
    expect(pullLines(pulls, COUNTRIES)).toEqual([
      `${T.hub.videosTitle}: ${ltr('2026-12-14')}`,
      `سوريا: ${ltr('2026-12-14')} · ${T.hub.pullErrors.partial}`,
      `الأردن: — · ${T.hub.lastTryFailed}: ${T.hub.pullErrors.not_built}`,
    ]);
    expect(pullLines([], COUNTRIES)).toEqual([`${T.hub.videosTitle}: —`, 'سوريا: —', 'الأردن: —']);
  });

  it('سبب مش معروف ما بيطلع كود خام', () => {
    expect(pullErrorWord('hub_denied')).toBe(T.hub.errors.hub_denied);
    expect(pullErrorWord('weird_code')).toBe(T.hub.errors.generic);
    expect(pullErrorWord(undefined)).toBe(T.hub.errors.generic);
    expect(pullErrorWord('constructor')).toBe(T.hub.errors.generic);
  });

  it('نتيجة «اسحب هلق»: تم · ما انربط · أبواب فاشلة بأسبابها · خطأ', () => {
    expect(pulledNote(200, { linked: true, doors: [{ kind: 'videos', ok: true }, { kind: 'results', country: 'SY', ok: true }] }, COUNTRIES)).toBe(T.hub.pulled);
    expect(pulledNote(200, { linked: false, doors: [] }, COUNTRIES)).toBe(T.hub.unlinked);
    expect(pulledNote(200, { linked: true, doors: [{ kind: 'videos', ok: true, error: 'partial' }] }, COUNTRIES)).toBe(T.hub.pulledPartial); // ناقصة ما بتنقال «تم»
    expect(pulledNote(200, { linked: true, running: true, doors: [] }, COUNTRIES)).toBe(T.hub.pullRunning);
    expect(pulledNote(200, { linked: false, reason: 'key_unreadable', doors: [] }, COUNTRIES)).toBe(T.hub.keyUnreadable);
    expect(pulledNote(200, { linked: true, doors: [{ kind: 'videos', ok: true }, { kind: 'results', country: 'JO', ok: false, error: 'hub_denied' }] }, COUNTRIES)).toBe(`${T.hub.pulledWith} الأردن: ${T.hub.errors.hub_denied}`);
    expect(pulledNote(0, null, COUNTRIES)).toBe(T.hub.errors.network);
    expect(pulledNote(403, { error: 'forbidden' }, COUNTRIES)).toBe(T.hub.errors.forbidden);
  });
});

describe('«كمان»', () => {
  const data = (numbers: string[], nextCursor: string | null) => viewOf(200, okBody({ items: numbers.map((number) => ({ number })), nextCursor })) as Extract<ReturnType<typeof viewOf>, { kind: 'data' }>;

  it('الصفحة الجاية بتنضاف تحت، ومؤشرها هو الجديد', () => {
    const m = mergeMore(data(['A'], 'c1'), data(['B'], 'c2'));
    expect(m.view).toMatchObject({ kind: 'data', nextCursor: 'c2' });
    expect(m.view.kind === 'data' && m.view.cards.map((r) => r.number)).toEqual(['A', 'B']);
    expect(m.under).toBeNull();
  });

  it('صفحة جاية فاضية = آخر القائمة: بلا «كمان» وبلا خطأ', () => {
    const m = mergeMore(data(['A'], 'c1'), data([], null));
    expect(m.view).toMatchObject({ kind: 'data', nextCursor: null });
    expect(m.under).toBeNull();
  });

  it('فشل: البطاقات ومؤشرها مكانهم (يجرّب كمان مرة) والسبب تحتهم بجملته', () => {
    const prev = data(['A'], 'c1');
    for (const [status, body, sentence] of [[0, null, T.hub.errors.network], [502, { error: 'hub_throttled' }, T.hub.errors.hub_throttled], [200, okBody({ linked: false }), T.hub.unlinked]] as const) {
      const m = mergeMore(prev, viewOf(status, body));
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
    expect(ltr('—')).toBe('—');
  });

  it('قيمة عدائية: أحرف اتجاه وتحكم بتنشال، الطويل بينقص، المجهول من الجدول ما بيصير دالة، واسم البلد منقّى', () => {
    const evil = `RDY‮01⁩\u0000_V1`;
    expect(cell(evil)).toBe('RDY01_V1');
    expect(cell('x'.repeat(5000))).toHaveLength(64);
    expect(Array.from(cell('😀'.repeat(100)))).toHaveLength(64);
    expect(cell('‮⁩')).toBe('—');
    expect(cell({ a: 1 })).toBe('—');
    expect(cell(['a'])).toBe('—');
    expect(cell(Number.NaN)).toBe('—');
    expect(lineOf({ number: evil, bankStatus: 'constructor', countries: [{ name: 'س‮وريا', judged: true, verdict: 'toString' }] }).head).not.toMatch(/[‪-‮]|function/);
    expect(lineOf({ bankStatus: 'constructor' }).bank).toBe(`${T.hub.bankStatus}: constructor`);
    const v = viewOf(200, okBody({ countries: [{ code: 'SY', name: 'س‮وريا' }, { code: '', name: 'x' }, null] }));
    expect(v.kind === 'data' && v.countries).toEqual([{ code: 'SY', name: 'سوريا' }]);
  });
});
