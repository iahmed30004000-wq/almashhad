// بطاقة «من الميديا باير» بدرج الإعدادات: بنك الفيديو ونتائج التيست، قراءة بس. الحكم للعرض بس (ما بنحسبه ولا بنبني عليه).
// بتسأل الخادم (/api/hub/*) لما الدرج مفتوح بس، مرة عند الفتح وعند «حدّث» (الخادم بيخزّن الرد، فما في تحديث دوري). كله DOM وأحداث.
import { T } from '../i18n/ar';
import { el } from './dom';

export interface HubPanel {
  root: HTMLElement;
  start: () => void;
  stop: () => void;
}

export interface HubCountry {
  code: string;
  name: string;
}
export interface HubLine {
  country?: unknown;
  name?: unknown;
  judged?: unknown;
  verdict?: unknown;
  confirmedOrders?: unknown;
  decidedOn?: unknown;
}
export interface HubCard {
  number?: unknown;
  productCode?: unknown;
  bankStatus?: unknown;
  countries?: unknown;
}
export interface HubPull {
  kind?: unknown;
  country?: unknown;
  tried?: unknown;
  ok?: unknown;
  error?: unknown;
  lastOkAt?: unknown;
}

/** كل حالات الشاشة الصادقة: ولا وحدة بتعلّق ولا بتضل فاضية بلا كلمة. */
export type HubView =
  | { kind: 'unlinked'; unreadable: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'data'; cards: HubCard[]; nextCursor: string | null; countries: HubCountry[]; products: string[]; pulls: HubPull[]; linked: boolean };

const TIMEOUT_MS = 45000; // تقني: مهلة النداء من الشاشة (الخادم بيرد «لسا شغّالة» قبلها بالسحب الطويل)

const MAX_CELL = 64; // تقني: أطول قيمة بنعرضها بخلية (الخادم بينقّي، وهاد خط دفاع تاني)
// eslint-disable-next-line no-control-regex -- بنشيل أحرف التحكم وأحرف اتجاه الكتابة (RTL/LTR) من أي قيمة جاية من برّا
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** الناقص «—» (مش صفر ولا فاضي). نص أو رقم بس؛ بلا أحرف تحكم ولا اتجاه، ومقصوص. */
export const cell = (v: unknown): string => {
  if (v === null || v === undefined || v === '' || !(typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) return T.hub.none;
  const t = Array.from(String(v).replace(HIDDEN, '')).slice(0, MAX_CELL).join(''); // بالأحرف الكاملة (مش نص زوج بديل)
  return t === '' ? T.hub.none : t;
};

/** تاريخ ISO من الميديا باير ← يوم بأرقام غربية؛ غير هيك «—». */
export const dayOf = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : T.hub.none);

const word = (map: Record<string, string>, v: unknown): string => (typeof v === 'string' && v ? (Object.hasOwn(map, v) ? map[v] : cell(v)) : T.hub.none);

const asText = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** رد /api/hub/bank (حالة HTTP وجسمه) ← حالة الشاشة. نقية: الاختبار بيمرّ عليها كل حالة. */
export function viewOf(status: number, body: unknown): HubView {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (status === 0) return { kind: 'error', message: T.hub.errors.network };
  if (status === 401) return { kind: 'error', message: T.hub.errors.signedOut };
  if (status !== 200) {
    const code = typeof b.error === 'string' ? b.error : status === 403 ? 'forbidden' : '';
    return { kind: 'error', message: Object.hasOwn(T.hub.errors, code) ? T.hub.errors[code] : T.hub.errors.generic };
  }
  if (!Array.isArray(b.items) || !Array.isArray(b.countries)) return { kind: 'error', message: T.hub.errors.generic };
  const cards = b.items.filter((r): r is HubCard => !!r && typeof r === 'object' && !Array.isArray(r));
  const pulls = Array.isArray(b.pulls) ? b.pulls.filter((r): r is HubPull => !!r && typeof r === 'object') : [];
  // ما انربط لسا وما في شي مسحوب من قبل: كلمة «ما انربط» (مش قائمة فاضية)
  if (b.linked === false && !cards.length && !pulls.some((p) => p.tried === true)) return { kind: 'unlinked', unreadable: b.reason === 'key_unreadable' };
  const countries = b.countries.flatMap((c): HubCountry[] => (c && typeof c === 'object' && asText((c as HubCountry).code) ? [{ code: String((c as HubCountry).code), name: cell((c as HubCountry).name) }] : []));
  const products = Array.isArray(b.products) ? b.products.filter((p): p is string => typeof p === 'string' && p !== '') : [];
  return { kind: 'data', cards, nextCursor: asText(b.nextCursor), countries, products, pulls, linked: b.linked !== false };
}

/** كلمة حالة الشاشة اللي مش بطاقات (للعرض). `filtered` = في فلتر شغّال. */
export function noteOf(v: HubView, filtered = false): string | null {
  switch (v.kind) {
    case 'unlinked':
      return v.unreadable ? T.hub.keyUnreadable : T.hub.unlinked;
    case 'error':
      return v.message;
    case 'data':
      return v.cards.length ? null : filtered ? T.hub.emptyFilter : T.hub.emptyPull;
  }
}

/** أرقام ورموز وتواريخ بنص عربي: معزولة LTR حتى ما ينقلب ترتيبها (2026-12-01 ما تصير 01-12-2026). «—» بيضل زي ما هو. */
export const ltr = (s: string): string => (s === T.hub.none ? s : `\u2066${s}\u2069`);

/**
 * «كمان»: الصفحة الجاية بتنضاف تحت اللي معروض. صفحة جاية فاضية = آخر القائمة (بنشيل «كمان»)؛ وأي فشل بيترك اللي معروض
 * وبيحط سببه تحته (واللي معروض بيضل مكانه مع مؤشره عشان يقدر يجرّب كمان مرة). نقية: الاختبار بيمرّ عليها.
 */
export function mergeMore(prev: Extract<HubView, { kind: 'data' }>, next: HubView): { view: HubView; under: string | null } {
  if (next.kind === 'data') return { view: { ...next, cards: [...prev.cards, ...next.cards] }, under: null };
  return { view: prev, under: noteOf(next) ?? T.hub.errors.generic };
}

/** كلمة سبب سحبة فاشلة (كود من الخادم): معروف بكلمته، وغير المعروف «عام» (ما بنطلّع كود خام). */
export const pullErrorWord = (code: unknown): string => {
  const c = typeof code === 'string' ? code : '';
  if (Object.hasOwn(T.hub.pullErrors, c)) return T.hub.pullErrors[c];
  return Object.hasOwn(T.hub.errors, c) ? T.hub.errors[c] : T.hub.errors.generic;
};

/** بطاقة فيديو: الرأس (رقمه ومنتجه)، حالة البنك (وحدة للفيديو)، وسطر لكل بلد. «ما في صف لهالبلد» = «ما انحكم بهالبلد»، ما بنخمّن ولا بننسخ. */
export function lineOf(card: HubCard): { head: string; bank: string; lines: string[] } {
  const C = T.hub.col;
  const lines = (Array.isArray(card.countries) ? card.countries : []).filter((l): l is HubLine => !!l && typeof l === 'object').map((l) => {
    const name = cell(l.name ?? l.country);
    if (l.judged !== true) return `${name}: ${T.hub.notJudged}`;
    return `${name}: ${word(T.hub.verdicts, l.verdict)} · ${C.orders}: ${ltr(cell(typeof l.confirmedOrders === 'number' ? l.confirmedOrders : null))} · ${C.decided}: ${ltr(dayOf(l.decidedOn))}`;
  });
  return { head: `${ltr(cell(card.number))} · ${ltr(cell(card.productCode))}`, bank: `${T.hub.bankStatus}: ${word(T.hub.statuses, card.bankStatus)}`, lines };
}

/** «آخر سحبة» لكل باب: بنك الفيديو وكل بلد بالقائمة. اللي ما انسحب «—»؛ الفاشلة بتنقال بسببها، والناقصة بتنقال. */
export function pullLines(pulls: HubPull[], countries: HubCountry[]): string[] {
  const one = (label: string, p: HubPull | undefined): string => {
    const base = `${label}: ${ltr(dayOf(p?.lastOkAt))}`;
    if (!p || p.tried !== true) return base;
    if (p.ok === false) return `${base} · ${T.hub.lastTryFailed}: ${pullErrorWord(p.error)}`;
    return p.error === 'partial' ? `${base} · ${T.hub.pullErrors.partial}` : base;
  };
  return [one(T.hub.videosTitle, pulls.find((p) => p.kind === 'videos')), ...countries.map((c) => one(c.name, pulls.find((p) => p.kind === 'results' && p.country === c.code)))];
}

/** نتيجة «اسحب هلق» بكلمة: ما انربط · فشل أبواب بأسبابها · تم. */
export function pulledNote(status: number, body: unknown, countries: HubCountry[]): string {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (status !== 200) {
    const v = viewOf(status, body);
    return v.kind === 'error' ? v.message : T.hub.errors.generic;
  }
  if (b.linked === false) return b.reason === 'key_unreadable' ? T.hub.keyUnreadable : T.hub.unlinked;
  const doors = Array.isArray(b.doors) ? (b.doors as Record<string, unknown>[]) : [];
  if (b.running === true) return T.hub.pullRunning;
  const failed = doors.filter((d) => d && d.ok === false).map((d) => `${d.kind === 'videos' ? T.hub.videosTitle : cell(countries.find((c) => c.code === d.country)?.name ?? d.country)}: ${pullErrorWord(d.error)}`);
  if (failed.length) return `${T.hub.pulledWith} ${failed.join(' · ')}`;
  return doors.some((d) => d && d.error === 'partial') ? T.hub.pulledPartial : T.hub.pulled;
}

interface Reply {
  status: number;
  body: unknown;
}

async function send(method: 'GET' | 'POST' | 'PUT', path: string, payload?: unknown): Promise<Reply> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(path, { method, credentials: 'same-origin', signal: ctl.signal, ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload ?? {}) }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(t);
  }
}

const bankPath = (country: string, product: string, cursor: string | null): string => {
  const q = new URLSearchParams(); // عدد البطاقات بالصفحة: إعداد hub.cardsPerPage عند الخادم
  if (country) q.set('country', country);
  if (product) q.set('product', product);
  if (cursor) q.set('cursor', cursor);
  return q.size ? `/api/hub/bank?${q}` : '/api/hub/bank';
};

export function buildHubPanel(): HubPanel {
  const root = el('section', { class: 'g open connect board hub' }, el('div', { class: 'g-head static' }, el('span', { text: T.hub.title })));
  const body = el('div', { class: 'g-body' });
  root.append(body);
  let view: HubView | null = null; // null = لسا بيحمّل
  let active = false;
  let busy = false; // قراءة شغّالة
  let pulling = false; // «اسحب هلق» شغّال
  let under: string | null = null; // سبب فشل «كمان» تحت البطاقات
  let pulled: string | null = null; // نتيجة آخر «اسحب هلق»
  let country = ''; // فلتر البلد ('' = الكل)
  let product = ''; // فلتر المنتج
  let draft: HubCountry[] | null = null; // قائمة البلدان وهي عم تتعدّل (null = مش مفتوحة للتعديل)
  let draftNote: string | null = null;
  let countriesOpen = false; // قسم البلدان مفتوح (بيضل مفتوح بعد إعادة الرسم)
  let gen = 0; // رد جاي من تحميل قديم (إغلاق الدرج أو فلتر جديد أو «حدّث») بيتجاهل

  async function load(more: boolean): Promise<void> {
    const mine = gen;
    const prev = view;
    const cursor = more && prev?.kind === 'data' ? prev.nextCursor : null;
    if (busy && more) return;
    busy = true;
    if (!more) view = prev?.kind === 'data' ? prev : null; // الفلتر الجديد: بنضل نعرض القديم لحد ما يجي الجديد (بدون وميض)
    render();
    const r = await send('GET', bankPath(country, product, cursor));
    if (mine !== gen || !active) return; // رد قديم: ما بيلمس علم «شغّال» تبع النداء الأحدث
    busy = false;
    const next = viewOf(r.status, r.body);
    if (more && prev?.kind === 'data') {
      const m = mergeMore(prev, next);
      view = m.view;
      under = m.under;
    } else {
      view = next;
      under = null;
    }
    render();
  }

  async function pullNow(): Promise<void> {
    if (pulling) return;
    pulling = true;
    pulled = null;
    render();
    const r = await send('POST', '/api/hub/pull');
    pulling = false; // حتى لو انسكّرت الشاشة بالنص: بدونها بيضل الزر معطّل
    if (!active) return;
    pulled = pulledNote(r.status, r.body, view?.kind === 'data' ? view.countries : []);
    gen += 1;
    busy = false;
    void load(false);
  }

  function chip(label: string, on: boolean, k: string, pick: () => void): HTMLElement {
    const b = el('button', { class: on ? 'ghost on' : 'ghost', type: 'button', 'data-k': k, 'aria-pressed': on ? 'true' : 'false', text: label });
    b.addEventListener('click', () => {
      if (on) return;
      pick();
      gen += 1;
      busy = false;
      under = null;
      void load(false);
    });
    return b;
  }

  function filters(v: Extract<HubView, { kind: 'data' }>): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: T.hub.countryFilter }));
    const row = el('div', { class: 'conn-line' });
    row.append(chip(T.hub.filterAll, country === '', 'c-all', () => (country = '')));
    for (const c of v.countries) row.append(chip(c.name, country === c.code, `c-${c.code}`, () => (country = c.code)));
    box.append(row);
    const sel = el('select', { 'data-k': 'product', 'aria-label': T.hub.productFilter });
    sel.append(el('option', { value: '', text: T.hub.allProducts }));
    for (const p of v.products) sel.append(el('option', { value: p, text: cell(p) }));
    sel.value = v.products.includes(product) ? product : '';
    sel.addEventListener('change', () => {
      product = sel.value;
      gen += 1;
      busy = false;
      under = null;
      void load(false);
    });
    box.append(sel);
    return box;
  }

  function cardsBox(v: Extract<HubView, { kind: 'data' }>): HTMLElement {
    const out = el('div', { class: 'conn-src' }, el('h4', { text: T.hub.videosTitle }));
    out.append(el('p', { class: 'hint small', text: T.hub.displayOnly }));
    const note = noteOf(v, country !== '' || product !== '');
    if (note) out.append(el('p', { class: 'hint', role: 'status', text: note }));
    for (const c of v.cards) {
      const l = lineOf(c);
      out.append(el('div', { class: 'conn-source' }, el('div', { class: 'conn-line' }, el('b', { text: l.head })), el('p', { class: 'hint small', text: l.bank }), ...l.lines.map((t) => el('p', { class: 'hint small', text: t }))));
    }
    if (under) out.append(el('p', { class: 'hint warn', role: 'status', text: under }));
    if (v.nextCursor) {
      const more = el('button', { class: 'ghost', type: 'button', 'data-k': 'more', text: busy ? T.hub.loading : T.hub.more });
      more.disabled = busy;
      more.addEventListener('click', () => void load(true));
      out.append(more);
    }
    return out;
  }

  function sourceBox(v: Extract<HubView, { kind: 'data' }>): HTMLElement {
    const out = el('div', { class: 'conn-src' }, el('h4', { text: T.hub.lastPull }), el('p', { class: 'hint small', text: T.hub.source }));
    if (!v.linked) out.append(el('p', { class: 'hint warn', role: 'status', text: T.hub.staleUnlinked }));
    for (const t of pullLines(v.pulls, v.countries)) out.append(el('p', { class: 'hint small', text: t }));
    return out;
  }

  function countriesBox(v: Extract<HubView, { kind: 'data' }>): HTMLElement {
    const det = el('details', { class: 'conn-src', 'data-k': 'countries-box' }, el('summary', { text: T.hub.countriesTitle }));
    det.open = countriesOpen || draft !== null;
    det.addEventListener('toggle', () => {
      countriesOpen = det.open;
    });
    if (draft === null) {
      const edit = el('button', { class: 'ghost', type: 'button', 'data-k': 'countries-edit', text: T.hub.edit });
      edit.addEventListener('click', () => {
        draft = v.countries.map((c) => ({ ...c }));
        draftNote = null;
        render();
      });
      det.append(el('p', { class: 'hint small', text: T.hub.countriesHelp }), ...v.countries.map((c) => el('p', { class: 'hint small', text: `${ltr(c.code)} · ${c.name}` })), edit);
      return det;
    }
    for (const [i, c] of draft.entries()) {
      const rm = el('button', { class: 'ghost', type: 'button', 'data-k': `rm-${i}`, text: T.hub.remove, disabled: draft.length <= 1 });
      rm.addEventListener('click', () => {
        draft?.splice(i, 1);
        render();
      });
      det.append(el('div', { class: 'conn-line' }, el('b', { text: `${ltr(c.code)} · ${c.name}` }), rm));
    }
    const code = el('input', { type: 'text', maxlength: '2', dir: 'ltr', placeholder: T.hub.countryCode, 'data-k': 'new-code', 'aria-label': T.hub.countryCode });
    const name = el('input', { type: 'text', maxlength: '40', placeholder: T.hub.countryName, 'data-k': 'new-name', 'aria-label': T.hub.countryName });
    const add = el('button', { class: 'ghost', type: 'button', 'data-k': 'country-add', text: T.hub.add });
    add.addEventListener('click', () => {
      const c = code.value.trim().toUpperCase();
      const n = name.value.trim();
      if (!/^[A-Z]{2}$/.test(c) || !n || draft?.some((d) => d.code === c)) {
        draftNote = T.hub.countryBad;
        render();
        return;
      }
      draft?.push({ code: c, name: n });
      draftNote = null;
      render();
    });
    const save = el('button', { class: 'ghost', type: 'button', 'data-k': 'countries-save', text: T.hub.save });
    save.addEventListener('click', () => void saveCountries());
    const cancel = el('button', { class: 'ghost', type: 'button', 'data-k': 'countries-cancel', text: T.hub.cancel });
    cancel.addEventListener('click', () => {
      draft = null;
      draftNote = null;
      render();
    });
    det.append(el('div', { class: 'conn-line' }, code, name, add), ...(draftNote ? [el('p', { class: 'hint warn', role: 'status', text: draftNote })] : []), el('div', { class: 'conn-line' }, save, cancel));
    return det;
  }

  async function saveCountries(): Promise<void> {
    if (!draft) return;
    const r = await send('PUT', '/api/hub/countries', { countries: draft });
    if (!active) return;
    if (r.status !== 200) {
      const v = viewOf(r.status, r.body);
      draftNote = r.status === 400 ? T.hub.countryBad : v.kind === 'error' ? v.message : T.hub.errors.generic;
      render();
      return;
    }
    const saved = (r.body as { countries?: { code?: unknown }[] } | null)?.countries;
    if (country && Array.isArray(saved) && !saved.some((c) => c.code === country)) country = ''; // البلد اللي كان مفلتر انحذف: نرجع «الكل»
    draft = null;
    draftNote = null;
    gen += 1;
    busy = false;
    void load(false);
  }

  function render(): void {
    if (!active) return;
    const focused = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement.dataset.k : undefined; // اللي ضاغط عليه: بنرجّع التركيز لنفس الزر بعد إعادة الرسم
    const refresh = el('button', { class: 'ghost', type: 'button', 'data-k': 'refresh', text: T.hub.refresh });
    refresh.addEventListener('click', () => reload());
    const pull = el('button', { class: 'ghost', type: 'button', 'data-k': 'pull', text: pulling ? T.hub.pulling : T.hub.pull });
    pull.disabled = pulling;
    pull.addEventListener('click', () => void pullNow());
    const parts: HTMLElement[] = [el('p', { class: 'hint', text: T.hub.help }), el('div', { class: 'conn-line' }, refresh, pull)];
    if (pulled) parts.push(el('p', { class: 'hint', role: 'status', text: pulled }));
    if (view === null) parts.push(el('p', { class: 'hint', role: 'status', text: T.hub.loading }));
    else if (view.kind !== 'data') {
      parts.push(el('p', { class: view.kind === 'error' ? 'hint warn' : 'hint', role: 'status', text: noteOf(view) ?? T.hub.errors.generic }));
      if (view.kind === 'error') {
        const retry = el('button', { class: 'ghost', type: 'button', 'data-k': 'retry', text: T.hub.retry });
        retry.addEventListener('click', () => reload());
        parts.push(retry);
      }
    } else parts.push(filters(view), cardsBox(view), sourceBox(view), countriesBox(view));
    body.replaceChildren(...parts);
    if (focused) body.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus();
  }

  function reload(): void {
    gen += 1;
    busy = false;
    under = null;
    void load(false);
  }

  return {
    root,
    start() {
      if (active) return;
      active = true;
      reload();
    },
    stop() {
      active = false;
      gen += 1;
    },
  };
}
