// بطاقة «من الميديا باير» بدرج الإعدادات: بنك الفيديو ونتائج التيست، قراءة بس. الحكم للعرض بس (ما بنحسبه ولا بنبني عليه).
// بتسأل الخادم (/api/hub/*) لما الدرج مفتوح بس، مرة عند الفتح وعند «حدّث» (الخادم بيخزّن الرد، فما في تحديث دوري). كله DOM وأحداث.
import { T } from '../i18n/ar';
import { el } from './dom';

export interface HubPanel {
  root: HTMLElement;
  start: () => void;
  stop: () => void;
}

export type HubDoor = 'videos' | 'results';
export type HubRow = Record<string, string | number | null | undefined>;

/** كل حالات الشاشة الصادقة: ولا وحدة بتعلّق ولا بتضل فاضية بلا كلمة. */
export type HubView =
  | { kind: 'unlinked'; unreadable: boolean }
  | { kind: 'absent'; reason: 'not_ready' | 'not_built' }
  | { kind: 'error'; message: string }
  | { kind: 'empty' }
  | { kind: 'data'; rows: HubRow[]; nextCursor: string | null; skipped: number; displayOnly: boolean };

const PAGE = 50; // تقني: كم صف بالنداء الواحد (حد العقد 200)
const TIMEOUT_MS = 45000; // تقني: مهلة النداء من الشاشة (الخادم عنده مهلته لحاله)
const PATHS: Record<HubDoor, string> = { videos: '/api/hub/videos', results: '/api/hub/test-results' };

const MAX_CELL = 64; // تقني: أطول قيمة بنعرضها بخلية (الخادم بينقّي، وهاد خط دفاع تاني)
// eslint-disable-next-line no-control-regex -- بنشيل أحرف التحكم وأحرف اتجاه الكتابة (RTL/LTR) من أي قيمة جاية من برّا
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** الناقص «—» (مش صفر ولا فاضي). نص أو رقم بس؛ بلا أحرف تحكم ولا اتجاه، ومقصوص. */
export const cell = (v: unknown): string => {
  if (v === null || v === undefined || v === '' || !(typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)))) return T.hub.none;
  const t = Array.from(String(v).replace(HIDDEN, '')).slice(0, MAX_CELL).join(''); // بالأحرف الكاملة (مش نص زوج بديل)
  return t === '' ? T.hub.none : t;
};

/** تاريخ ISO من الميديا باير ← يوم بأرقام غربية؛ غير هيك «—». */
export const dayOf = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : T.hub.none);

const word = (map: Record<string, string>, v: unknown): string => (typeof v === 'string' && v ? (Object.hasOwn(map, v) ? map[v] : cell(v)) : T.hub.none);

/** رد الباب (حالة HTTP وجسمه) ← حالة الشاشة. نقية: الاختبار بيمرّ عليها كل صف. */
export function viewOf(door: HubDoor, status: number, body: unknown): HubView {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (status === 0) return { kind: 'error', message: T.hub.errors.network };
  if (status === 401) return { kind: 'error', message: T.hub.errors.signedOut };
  if (status !== 200) {
    const code = typeof b.error === 'string' ? b.error : status === 403 ? 'forbidden' : '';
    return { kind: 'error', message: Object.hasOwn(T.hub.errors, code) ? T.hub.errors[code] : T.hub.errors.generic };
  }
  if (b.linked === false) return { kind: 'unlinked', unreadable: b.reason === 'key_unreadable' };
  if (b.available === false) return { kind: 'absent', reason: b.reason === 'not_built' ? 'not_built' : 'not_ready' };
  if (!Array.isArray(b.items)) return { kind: 'error', message: T.hub.errors.generic };
  const rows = b.items.filter((r): r is HubRow => !!r && typeof r === 'object' && !Array.isArray(r));
  if (!rows.length) return { kind: 'empty' };
  return {
    kind: 'data',
    rows,
    nextCursor: typeof b.nextCursor === 'string' && b.nextCursor ? b.nextCursor : null,
    skipped: typeof b.skipped === 'number' && b.skipped > 0 ? b.skipped : 0,
    displayOnly: door === 'results' || b.displayOnly === true,
  };
}

/** كلمة حالة الشاشة اللي مش بيانات (للعرض). */
export function noteOf(v: HubView): string | null {
  switch (v.kind) {
    case 'unlinked':
      return v.unreadable ? T.hub.keyUnreadable : T.hub.unlinked;
    case 'absent':
      return v.reason === 'not_built' ? T.hub.notBuilt : T.hub.notReady;
    case 'error':
      return v.message;
    case 'empty':
      return T.hub.empty;
    default:
      return null;
  }
}

/** أرقام ورموز وتواريخ بنص عربي: معزولة LTR حتى ما ينقلب ترتيبها (2026-12-01 ما تصير 01-12-2026). «—» بيضل زي ما هو. */
export const ltr = (s: string): string => (s === T.hub.none ? s : `\u2066${s}\u2069`);

/**
 * «كمان»: الصفحة الجاية بتنضاف تحت اللي معروض. صفحة جاية فاضية = آخر القائمة (بنشيل «كمان» وما بنقول «فاضي»)؛ وأي فشل بيترك اللي معروض
 * وبيحط سببه تحته (واللي معروض بيضل مكانه مع مؤشره عشان يقدر يجرّب كمان مرة). نقية: الاختبار بيمرّ عليها.
 */
export function mergeMore(prev: Extract<HubView, { kind: 'data' }>, next: HubView): { view: HubView; under: string | null } {
  if (next.kind === 'data') return { view: { ...next, rows: [...prev.rows, ...next.rows], skipped: prev.skipped + next.skipped }, under: null };
  if (next.kind === 'empty') return { view: { ...prev, nextCursor: null }, under: null };
  return { view: prev, under: noteOf(next) ?? T.hub.errors.generic };
}

/** سطر صف: الرقم + منتجه + حالته، وتحتو التفاصيل. الأرقام والرموز LTR. */
export function lineOf(door: HubDoor, r: HubRow): { head: string; detail: string } {
  const C = T.hub.col;
  if (door === 'videos') {
    return { head: `${ltr(cell(r.number))} · ${ltr(cell(r.productCode))} · ${word(T.hub.statuses, r.status)}`, detail: `${C.created}: ${ltr(dayOf(r.createdAt))} · ${C.updated}: ${ltr(dayOf(r.updatedAt))}` };
  }
  return {
    head: `${ltr(cell(r.number))} · ${ltr(cell(r.productCode))} · ${word(T.hub.countries, r.country)} · ${word(T.hub.verdicts, r.verdict)}`,
    detail: `${C.orders}: ${ltr(cell(typeof r.confirmedOrders === 'number' ? r.confirmedOrders : null))} · ${C.decided}: ${ltr(dayOf(r.decidedOn))} · ${C.basis}: ${ltr(cell(r.basis))}`,
  };
}

async function ask(door: HubDoor, cursor: string | null): Promise<{ status: number; body: unknown }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const q = `?limit=${PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const r = await fetch(PATHS[door] + q, { credentials: 'same-origin', signal: ctl.signal });
    return { status: r.status, body: await r.json().catch(() => null) };
  } catch {
    return { status: 0, body: null };
  } finally {
    clearTimeout(t);
  }
}

interface Slot {
  view: HubView | null; // null = لسا بيحمّل
  busy: boolean;
}

export function buildHubPanel(): HubPanel {
  const root = el('section', { class: 'g open connect board hub' }, el('div', { class: 'g-head static' }, el('span', { text: T.hub.title })));
  const body = el('div', { class: 'g-body' });
  root.append(body);
  const slots: Record<HubDoor, Slot> = { videos: { view: null, busy: false }, results: { view: null, busy: false } };
  let active = false;
  const noteUnder = new Map<HubDoor, string>(); // سبب فشل «كمان»، بيطلع تحت الصفوف
  let gen = 0; // رد جاي من تحميل قديم (إغلاق الدرج أو «حدّث» ثاني) بيتجاهل

  async function load(door: HubDoor, more: boolean): Promise<void> {
    const mine = gen;
    const slot = slots[door];
    if (slot.busy) return;
    const prev = slot.view;
    const cursor = more && prev?.kind === 'data' ? prev.nextCursor : null;
    slot.busy = true;
    if (!more) slot.view = null;
    render();
    const r = await ask(door, cursor);
    if (mine !== gen || !active) return; // رد قديم: ما بيلمس علم «شغّال» تبع النداء الأحدث
    slot.busy = false;
    const next = viewOf(door, r.status, r.body);
    // «كمان» بيزيد على اللي معروض؛ وفشلو بيترك اللي معروض ويقول السبب تحته
    if (more && prev?.kind === 'data') {
      const m = mergeMore(prev, next);
      slot.view = m.view;
      if (m.under) noteUnder.set(door, m.under);
      else noteUnder.delete(door);
    } else {
      slot.view = next;
      noteUnder.delete(door);
    }
    render();
  }
  function box(door: HubDoor, title: string): HTMLElement {
    const slot = slots[door];
    const out = el('div', { class: 'conn-src' }, el('h4', { text: title }));
    const v = slot.view;
    if (v === null) {
      out.append(el('p', { class: 'hint', role: 'status', text: T.hub.loading }));
      return out;
    }
    const note = noteOf(v);
    if (note) {
      out.append(el('p', { class: v.kind === 'error' ? 'hint warn' : 'hint', role: 'status', text: note }));
      if (v.kind === 'error') {
        const retry = el('button', { class: 'ghost', type: 'button', 'data-k': `retry-${door}`, text: T.hub.retry });
        retry.addEventListener('click', () => void load(door, false));
        out.append(retry);
      }
      return out;
    }
    if (v.kind !== 'data') return out;
    if (v.displayOnly) out.append(el('p', { class: 'hint small', text: T.hub.displayOnly }));
    for (const r of v.rows) {
      const l = lineOf(door, r);
      out.append(el('div', { class: 'conn-source' }, el('div', { class: 'conn-line' }, el('b', { text: l.head })), el('p', { class: 'hint small', text: l.detail })));
    }
    if (v.skipped) out.append(el('p', { class: 'hint small', text: `${T.hub.skippedNote} ${v.skipped}` }));
    const under = noteUnder.get(door);
    if (under) out.append(el('p', { class: 'hint warn', role: 'status', text: under }));
    if (v.nextCursor) {
      const more = el('button', { class: 'ghost', type: 'button', 'data-k': `more-${door}`, text: slot.busy ? T.hub.loading : T.hub.more });
      more.disabled = slot.busy;
      more.addEventListener('click', () => void load(door, true));
      out.append(more);
    }
    return out;
  }

  function render(): void {
    if (!active) return;
    const focused = document.activeElement instanceof HTMLElement && body.contains(document.activeElement) ? document.activeElement.dataset.k : undefined; // اللي ضاغط عليه: بنرجّع التركيز لنفس الزر بعد إعادة الرسم
    const refresh = el('button', { class: 'ghost', type: 'button', 'data-k': 'refresh', text: T.hub.refresh });
    refresh.addEventListener('click', () => reload());
    body.replaceChildren(el('p', { class: 'hint', text: T.hub.help }), refresh, box('videos', T.hub.videosTitle), box('results', T.hub.resultsTitle));
    if (focused) body.querySelector<HTMLElement>(`[data-k="${focused}"]`)?.focus();
  }

  function reload(): void {
    gen += 1;
    slots.videos.busy = slots.results.busy = false;
    void load('videos', false);
    void load('results', false);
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
