// بطاقة «لوحة الشغل» بدرج الإعدادات: عدّادات، شغلات «بدّها إيد»، مفاتيح المنفّذين (هيرمز وClaude)، ونص الربط بهيرمز.
// بتسأل الخادم لما الدرج مفتوح بس (start/stop)؛ كله DOM وأحداث، ما في رسم بالإطار. المفتاح الجديد بينعرض مرة وحدة وبينمسح من الذاكرة.
import { T } from '../i18n/ar';
import { el } from './dom';
import { hermesSetup } from './hermesSetup';

export interface BoardPanel {
  root: HTMLElement;
  start: () => void;
  stop: () => void;
}

interface Job {
  id: string;
  type: string;
  label: string;
  status: string;
  ref: string | null;
  handKind: string | null;
  handReason: string | null;
  driveUrl: string | null;
}
interface PieceSummary {
  summary: { product: string | null; type: string; source: string; n: number }[];
  types: Record<string, { label: string; raw: boolean; sources?: string[] }>;
  sources: Record<string, string>;
}
interface GapRow { type: string; label: string; need: number; needReal: number; needAi: number; haveReal: number; haveAi: number; missingReal: number; missingAi: number; pendingAi: number; credits: number }
interface GapProduct { product: string; name: string; combos?: { planned: number; queued: number; review?: number; done?: number; golden?: number; closed?: number }; types: GapRow[]; totals: { toQueueAi: number; credits: number; pendingAi: number }; action: string }
interface DownloadState { counts: Record<string, number>; notDownloaded: { link: string; state: string; reason: string | null; attempts: number }[] }
interface Card { id: string; code: string; batch: number; state: string; score: number }
interface Counts { product: string; all: string; meaningful: string; noRepeat: string; limiting: { type: string; label: string; have: number }[] }
interface Gap { settings?: { targetVideos: number; aiSharePct: number; seriesSize?: number }; products: GapProduct[] }
interface RoleKey {
  role: string;
  label: string;
  key: { id: string; lastUsedAt: string | null } | null;
}

const POLL_MS = 15000; // تقني: كل كم ثانية نحدّث اللوحة والدرج مفتوح (حدث واجهة)
const RECENT = 10; // تقني: كم شغلة بنعرض بالقائمة الأخيرة
const GAP_FULL_EVERY = 8; // تقني: كل كم تحديث نجيب «الناقص» لكل المنتجات (بين هيك المنتج المعروض بس)
const CARDS_SHOWN = 60; // تقني: كم بطاقة فيديو بنعرض (الأحدث أول، بلا الملغية)
const DL_SHOWN = 10; // تقني: كم رابط «ما نزل» بنعرض
const HAND_SHOWN = 30; // تقني: كم شغلة «بدّها إيد» بنعرض

const thousands = (v: string): string => v.replace(/\B(?=(\d{3})+(?!\d))/g, ','); // أرقام غربية بفواصل الآلاف (نص BigInt)
type ApiRes<R> = { status: number; body: R | null };
async function call<R>(method: string, path: string, body?: unknown): Promise<ApiRes<R>> {
  try {
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}), credentials: 'same-origin' });
    const json = (await r.json().catch(() => null)) as R | null;
    // a read that failed carries an error sentence, not the data: the screen must never take it for the data (it would throw halfway through drawing)
    return { status: r.status, body: method === 'GET' && !r.ok ? null : json };
  } catch {
    return { status: 0, body: null };
  }
}

const ago = (iso: string | null): string => {
  if (!iso) return T.board.neverCalled;
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); // وحدة: ميلي ثانية ← دقيقة
  return `${T.board.lastCall}: ${m < 1 ? T.board.lessThanOne : m} ${T.board.minutes}`;
};

export function buildBoardPanel(): BoardPanel {
  const root = el('section', { class: 'g open connect board' }, el('div', { class: 'g-head static' }, el('span', { text: T.board.title })));
  const body = el('div', { class: 'g-body' }, el('p', { class: 'hint', role: 'status', text: T.board.loading })); // قبل أول رد: كلمة، مش صفحة فاضية
  root.append(body);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let summary: Record<string, number> = {};
  let hand: Job[] = [];
  let dl: DownloadState | null = null;
  let recent: Job[] = [];
  let keys: RoleKey[] = [];
  let pieces: PieceSummary | null = null;
  let gap: Gap | null = null;
  let gapProduct = '';
  let cards: { product: string; list: Card[]; counts: Counts | null } | null = null; // بطاقات الفيديوهات وأعدادها للمنتج المعروض
  let gapConfirm = false;
  let asmConfirm = false;
  let askOwner = ''; // منتج وقف تخطيطه بسؤال «كمّل؟» (الضغطة الجاية بتكمّل)
  let gapPolls = 0;
  let failedLoad = false;
  let fresh: { role: string; token: string } | null = null; // المفتاح الجديد: بالذاكرة وبالشاشة لحد ما يتغيّر الدرج
  const notes = new Map<string, string>();

  const typing = (): boolean => {
    const a = document.activeElement;
    return !!a && body.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
  };

  const cardsFor = (p: string) => Promise.all([call<{ combos: Card[] }>('GET', `/api/pieces/combos?product=${encodeURIComponent(p)}&state=live&newest=1&limit=${CARDS_SHOWN}`), call<Counts>('GET', `/api/pieces/combos/counts?product=${encodeURIComponent(p)}`)]);
  /** رد قديم لمنتج تاني (تبديل المنتج بنص التحميل) بيتجاهل؛ والفشل بيخلّي القديم لنفس المنتج مكانه */
  function applyCards(p: string, cl: ApiRes<{ combos: Card[] }>, cn: ApiRes<Counts>): void {
    if (p !== (gapProduct || gap?.products[0]?.product || '')) return;
    if (cl.body) cards = { product: p, list: cl.body.combos, counts: cn.body ?? (cards?.product === p ? cards.counts : null) };
  }

  async function load(): Promise<void> {
    const single = gap !== null && gapProduct !== '' && gapPolls % GAP_FULL_EVERY !== 0; // كل كم تحديث نجيب كل المنتجات (منتج جديد أو انحذف)
    gapPolls += 1;
    const guess = gapProduct || gap?.products[0]?.product || '';
    const [s, h, r, k, pc, gp, cd, dw] = await Promise.all([
      call<{ summary: Record<string, number> }>('GET', '/api/jobs/summary'),
      call<{ jobs: Job[] }>('GET', `/api/jobs?status=needs_hand&limit=${HAND_SHOWN}`),
      call<{ jobs: Job[] }>('GET', `/api/jobs?limit=${RECENT}`),
      call<{ keys: RoleKey[] }>('GET', '/api/jobs/keys'),
      call<PieceSummary>('GET', '/api/pieces/summary'),
      call<Gap>('GET', single ? `/api/pieces/gap?product=${encodeURIComponent(gapProduct)}` : '/api/pieces/gap'), // أول مرة كل المنتجات، وبعدها المنتج المعروض بس
      guess ? cardsFor(guess) : Promise.resolve(null), // البطاقات والأعداد بنفس الدفعة (مش بعدها)
      call<DownloadState>('GET', '/api/jobs/downloads'),
    ]);
    failedLoad = !(s.body && h.body && r.body && k.body && pc.body && gp.body && dw.body);
    if (s.body) summary = s.body.summary;
    if (h.body) hand = h.body.jobs;
    if (dw.body) dl = dw.body;
    if (r.body) recent = r.body.jobs;
    if (k.body) keys = k.body.keys;
    if (pc.body) pieces = pc.body;
    if (gp.body) {
      if (single && gap) {
        const cur = gp.body.products[0];
        gap.settings = gp.body.settings ?? gap.settings;
        gap.products = cur ? gap.products.map((p) => (p.product === cur.product ? cur : p)) : gap.products.filter((p) => p.product !== gapProduct); // انحذف المنتج: بنشيله
      } else gap = gp.body;
    }
    const shown = gapProduct || gap?.products[0]?.product || '';
    if (cd) applyCards(guess, cd[0], cd[1]);
    else if (shown) {
      const [cl, cn] = await cardsFor(shown); // أول تحميل بس: المنتج ما كان معروف قبل الجلب
      applyCards(shown, cl, cn);
    }
    gapConfirm = false; // التأكيد بينتهي مع أول تحديث: ما بيضل جاهز لضغطة غلط
    render();
    schedule();
  }

  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = active ? setTimeout(() => (document.hidden ? schedule() : void load()), POLL_MS) : null; // التبويب مخفي: ما بنسأل
  }

  function render(): void {
    if (!active || typing()) return;
    body.replaceChildren(el('p', { class: 'hint', text: T.board.help }), ...(failedLoad ? [el('p', { class: 'hint warn', role: 'status', text: T.board.loadFailed })] : []), countsBox(), downloadsBox(), handBox(), piecesBox(), gapBox(), keysBox(), setupBox(), recentBox());
  }

  const countsBox = (): HTMLElement => el('p', { class: 'hint', text: Object.entries(T.board.counts).map(([k, v]) => `${v} ${summary[k] ?? 0}`).join(' · ') });

  /** حالة تنزيل الروابط، و«ما نزلوا» بسببهم (ولا رابط بيضيع ساكت). */
  function downloadsBox(): HTMLElement {
    const D = T.board.downloads;
    const box = el('div', { class: 'conn-src' }, el('h4', { text: D.title }));
    if (!dl) {
      box.append(el('p', { class: 'hint', text: D.none }));
      return box;
    }
    box.append(el('p', { class: 'hint', text: Object.entries(D.states).map(([k, v]) => `${v} ${dl?.counts[k] ?? 0}`).join(' · ') }));
    if (dl.notDownloaded.length) {
      box.append(el('p', { class: 'hint warn', text: D.failedTitle(dl.notDownloaded.length) }));
      const ul = el('ul', { class: 'conn-unlinked' });
      for (const l of dl.notDownloaded.slice(0, DL_SHOWN)) ul.append(el('li', { dir: 'auto', text: `${l.link} — ${D.states[l.state] ?? l.state}${l.reason ? `: ${l.reason}` : ''}` }));
      if (dl.notDownloaded.length > DL_SHOWN) ul.append(el('li', { text: D.more(dl.notDownloaded.length - DL_SHOWN) }));
      box.append(ul);
    }
    return box;
  }

  function handBox(): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: `${T.board.handTitle}${hand.length ? ` (${hand.length})` : ''}` }));
    if (!hand.length) box.append(el('p', { class: 'hint', text: T.board.noHand }));
    for (const j of hand) {
      const reason = j.handKind === 'stuck' ? T.board.reasons.stuck : (j.handReason ?? '');
      const requeue = el('button', { class: 'ghost', type: 'button', text: T.board.requeue });
      const cancel = el('button', { class: 'ghost', type: 'button', text: T.board.cancel });
      const done = el('button', { class: 'ghost', type: 'button', text: T.board.doneByHand });
      const act = (verb: string) => async () => {
        requeue.disabled = cancel.disabled = done.disabled = true;
        const r = await call<{ error?: string }>('POST', `/api/jobs/${j.id}/${verb}`);
        notes.set(`job:${j.id}`, r.status === 200 ? '' : (T.board.errors[r.body?.error ?? ''] ?? T.connect.failed));
        void load();
      };
      requeue.addEventListener('click', act('requeue'));
      cancel.addEventListener('click', act('cancel'));
      done.addEventListener('click', act('done'));
      box.append(el('div', { class: 'conn-source' }, el('div', { class: 'conn-line' }, el('b', { text: j.label }), el('span', { text: `${j.ref ? ` · ${j.ref}` : ''} · ${reason}` }), requeue, done, cancel), el('p', { class: 'hint', role: 'status', text: notes.get(`job:${j.id}`) ?? '' })));
    }
    return box;
  }

  function piecesBox(): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: T.board.pieces.title }));
    if (!pieces) return box;
    const total = new Map<string, number>();
    const products = new Set<string>();
    for (const r of pieces.summary) {
      total.set(`${r.type}|${r.source}`, (total.get(`${r.type}|${r.source}`) ?? 0) + r.n);
      products.add(r.product ?? '');
    }
    if (!pieces.summary.length) box.append(el('p', { class: 'hint', text: T.board.pieces.none }));
    else {
      const srcs = Object.keys(pieces.sources);
      const tbl = el('table', { class: 'conn-table' }, el('tr', {}, el('th', { text: T.board.pieces.type }), ...srcs.map((s) => el('th', { text: pieces?.sources[s] ?? s }))));
      for (const [t, def] of Object.entries(pieces.types)) tbl.append(el('tr', {}, el('td', { text: def.label }), ...srcs.map((s) => el('td', { text: def.sources?.includes(s) ? String(total.get(`${t}|${s}`) ?? 0) : T.board.pieces.na }))));
      box.append(tbl, el('p', { class: 'hint', text: T.board.pieces.products(products.size) }));
    }
    return box;
  }

  function gapBox(): HTMLElement {
    const G = T.board.gap;
    const box = el('div', { class: 'conn-src' }, el('h4', { text: G.title }));
    if (!gap || !gap.products.length) {
      box.append(el('p', { class: 'hint', text: G.none }));
      return box;
    }
    if (!gap.products.some((p) => p.product === gapProduct)) gapProduct = gap.products[0].product;
    const sel = el('select', { 'aria-label': G.product });
    for (const p of gap.products) sel.append(el('option', { value: p.product, text: p.name && p.name !== p.product ? `${p.product} · ${p.name}` : p.product }));
    sel.value = gapProduct;
    sel.addEventListener('change', () => {
      gapProduct = sel.value;
      gapConfirm = false;
      asmConfirm = false;
      sel.blur(); // وإلا render() بتتخطّى لأنه الاختيار لسا بالتركيز
      render();
      void load();
    });
    const cur = gap.products.find((p) => p.product === gapProduct) as GapProduct;
    const tbl = el('table', { class: 'conn-table' }, el('tr', {}, ...[G.type, G.need, G.real, G.ai, G.credits].map((h) => el('th', { text: h }))));
    for (const r of cur.types) tbl.append(el('tr', {}, el('td', { text: r.label }), el('td', { text: String(r.need) }), el('td', { text: G.haveOf(r.haveReal, r.missingReal) }), el('td', { text: `${G.haveOf(r.haveAi, r.missingAi)}${r.pendingAi ? ` · ${G.pending(r.pendingAi)}` : ''}` }), el('td', { text: String(r.credits) })));
    box.append(el('p', { class: 'hint', text: G.head(gap.settings?.targetVideos ?? 0, gap.settings?.aiSharePct ?? 0) }), sel, tbl, el('p', { class: 'hint', text: G.actions[cur.action] ?? '' }));
    if (cur.action === 'queue_flow' && cur.totals.toQueueAi > 0) {
      const clips = cur.totals.toQueueAi;
      const btn = el('button', { class: 'ghost', type: 'button', text: gapConfirm ? G.confirm(clips, cur.totals.credits) : G.queue(clips, cur.totals.credits) });
      btn.addEventListener('click', async () => {
        if (!gapConfirm) {
          gapConfirm = true;
          render();
          return;
        }
        btn.disabled = true;
        gapConfirm = false;
        const r = await call<{ queued: number; clips: number; credits: number; partial?: string; error?: string }>('POST', '/api/pieces/queue-flow', { product: cur.product, expectClips: clips });
        notes.set('gap', r.status === 200 && r.body ? `${r.body.queued ? G.queued(r.body.queued, r.body.clips, r.body.credits) : G.queuedNone}${r.body.partial ? ` · ${G.partial[r.body.partial] ?? ''}` : ''}` : (G.errors[r.body?.error ?? ''] ?? G.failed));
        void load();
      });
      box.append(btn);
    }
    box.append(asmBox(cur));
    const note = notes.get('gap');
    if (note) box.append(el('p', { class: 'hint', role: 'status', text: note }));
    return box;
  }

  /** المجمّع: خطّة التركيبات (الأفضل والأكثر اختلافاً أول) وإرسال السلسلة الجاية للمونتاج. */
  function asmBox(cur: GapProduct): HTMLElement {
    const A = T.board.assembler;
    const planned = cur.combos?.planned ?? 0;
    const queued = cur.combos?.queued ?? 0;
    const review = cur.combos?.review ?? 0;
    const box = el('div', { class: 'conn-src' }, el('h4', { text: A.title }), el('p', { class: 'hint', text: A.counts(planned, queued, review, cur.combos?.done ?? 0, cur.combos?.golden ?? 0, cur.combos?.closed ?? 0) }));
    const plan = el('button', { class: 'ghost', type: 'button', text: A.plan });
    plan.addEventListener('click', async () => {
      plan.disabled = true;
      const r = await call<{ planned: number; total: number; reason?: string; error?: string }>('POST', '/api/pieces/combos/plan', { product: cur.product, acknowledge: askOwner === cur.product });
      askOwner = r.body?.reason === 'ask_owner' || (askOwner === cur.product && r.body?.reason === 'call_limit') ? cur.product : ''; // وبعد التأكيد وحدّ الخطة الوحدة: التأكيد بيضل لحد ما تخلص
      notes.set('gap', r.status === 200 && r.body ? `${A.planned(r.body.planned, r.body.total)}${r.body.reason && A.reasons[r.body.reason] ? ` · ${A.reasons[r.body.reason]}` : ''}` : (A.errors[r.body?.error ?? ''] ?? A.failed));
      void load();
    });
    plan.textContent = askOwner === cur.product ? A.continueAnyway : A.plan;
    box.append(plan);
    const mine = cards?.product === cur.product ? cards : null;
    if (mine?.counts) {
      box.append(el('p', { class: 'hint', text: A.threeCounts(thousands(mine.counts.all), thousands(mine.counts.meaningful), thousands(mine.counts.noRepeat)) }));
      if (mine.counts.limiting.length) box.append(el('p', { class: 'hint', text: A.limiting(mine.counts.limiting.map((l) => `${l.label} (${l.have})`).join('، ')) }));
    }
    if (review > 0) {
      const seen = el('button', { class: 'ghost', type: 'button', text: A.watched(review) });
      seen.addEventListener('click', async () => {
        seen.disabled = true;
        const r = await call<{ watched: number; error?: string }>('POST', '/api/pieces/combos/watched', { product: cur.product, expect: review });
        notes.set('gap', r.status === 200 && r.body ? A.watchedDone(r.body.watched) : (A.errors[r.body?.error ?? ''] ?? A.failed));
        void load();
      });
      box.append(seen);
    }
    if (planned > 0) {
      const jobs = Math.min(planned, gap?.settings?.seriesSize ?? planned);
      const send = el('button', { class: 'ghost', type: 'button', text: asmConfirm ? A.confirm(jobs) : A.send(jobs) });
      send.addEventListener('click', async () => {
        if (!asmConfirm) {
          asmConfirm = true;
          render();
          return;
        }
        send.disabled = true;
        asmConfirm = false;
        const r = await call<{ queued: number; error?: string }>('POST', '/api/pieces/combos/queue', { product: cur.product, expectJobs: jobs });
        notes.set('gap', r.status === 200 && r.body ? A.sent(r.body.queued) : (A.errors[r.body?.error ?? ''] ?? A.failed));
        void load();
      });
      box.append(send);
    }
    if (mine?.list.length) {
      const grid = el('div', { class: 'conn-cards' });
      for (const c of mine.list) {
        const card = el('div', { class: 'conn-src' }, el('b', { text: c.code }), el('span', { class: 'hint', text: ` ${A.series(c.batch)} · ${A.states[c.state] ?? c.state}` }));
        if (c.state === 'done') {
          for (const [v, label] of [['worked', A.worked], ['failed', A.failedVerdict]] as const) {
            const b = el('button', { class: 'ghost', type: 'button', text: label, 'aria-label': `${label} ${c.code}` });
            b.addEventListener('click', async () => {
              b.disabled = true;
              const r = await call<{ error?: string }>('POST', `/api/pieces/combos/${c.id}/verdict`, { verdict: v });
              notes.set('gap', r.status === 200 ? '' : (A.errors[r.body?.error ?? ''] ?? A.failed));
              void load();
            });
            card.append(b);
          }
        }
        grid.append(card);
      }
      box.append(el('h4', { text: A.cardsTitle }), grid);
    }
    return box;
  }

  function keysBox(): HTMLElement {
    const box = el('div', { class: 'conn-keys' }, el('h4', { text: T.board.keysTitle }));
    for (const k of keys) {
      const who = T.board.roles[k.role] ?? k.label;
      const status = el('p', { class: 'hint', role: 'status', text: notes.get(`key:${k.role}`) ?? '' });
      const row = el('div', { class: 'conn-key' }, el('label', {}, el('span', { text: who }), el('b', { class: k.key ? 'ok' : 'warn', text: ` ${k.key ? T.board.hasKey : T.board.noKey}` })));
      if (k.key) {
        const keyInfo = k.key;
        row.append(el('p', { class: 'hint', text: ago(keyInfo.lastUsedAt) }));
        const test = el('button', { class: 'ghost', type: 'button', text: T.board.test });
        test.addEventListener('click', async () => {
          test.disabled = true;
          notes.set(`key:${k.role}`, T.board.testing);
          const r = await call<{ ok: boolean; tools: string[]; lastUsedAt: string | null }>('POST', '/api/jobs/keys/test', { role: k.role });
          notes.set(`key:${k.role}`, r.status === 200 && r.body?.ok ? T.board.testOk(r.body.tools.join(T.board.comma), ago(r.body.lastUsedAt)) : T.board.testBad);
          void load();
        });
        const revoke = el('button', { class: 'ghost', type: 'button', text: T.board.revoke });
        revoke.addEventListener('click', async () => {
          revoke.disabled = true;
          const r = await call<{ error?: string }>('DELETE', `/api/tokens/${keyInfo.id}`);
          notes.set(`key:${k.role}`, r.status === 200 ? '' : T.connect.failed);
          if (fresh?.role === k.role) fresh = null;
          void load();
        });
        row.append(test, revoke);
      } else {
        const make = el('button', { class: 'ghost', type: 'button', text: T.board.makeKey(who) });
        make.addEventListener('click', async () => {
          make.disabled = true;
          const r = await call<{ token?: string; error?: string }>('POST', '/api/jobs/keys', { role: k.role });
          if (r.status === 201 && r.body?.token) {
            fresh = { role: k.role, token: r.body.token };
            notes.delete(`key:${k.role}`);
          } else notes.set(`key:${k.role}`, T.board.errors[r.body?.error ?? ''] ?? T.connect.failed);
          void load();
        });
        row.append(make);
      }
      if (fresh && fresh.role === k.role) {
        const token = fresh.token;
        const out = el('input', { type: 'text', readonly: true, dir: 'ltr', value: token, 'aria-label': T.board.newKey });
        const copy = el('button', { class: 'ghost', type: 'button', text: T.board.copy });
        copy.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(token);
            copy.textContent = T.board.copied;
          } catch {
            out.select(); // المتصفح منع النسخ: التحديد اليدوي
          }
        });
        row.append(el('p', { class: 'hint', text: T.board.newKey }), out, copy);
      }
      row.append(status);
      box.append(row);
    }
    return box;
  }

  let setupOpen = false;
  function setupBox(): HTMLElement {
    const pre = el('pre', { class: 'check-out', dir: 'ltr', text: hermesSetup(location.origin) });
    const copy = el('button', { class: 'ghost', type: 'button', text: T.board.copy });
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(pre.textContent ?? '');
        copy.textContent = T.board.copied;
      } catch {
        /* التحديد اليدوي */
      }
    });
    const d = el('details', {}, el('summary', { text: T.board.setupTitle }), el('p', { class: 'hint', text: T.board.setupHelp }), copy, pre);
    d.open = setupOpen;
    d.addEventListener('toggle', () => (setupOpen = d.open));
    return d;
  }

  function recentBox(): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: T.board.recent }));
    if (!recent.length) box.append(el('p', { class: 'hint', text: T.board.none }));
    const ul = el('ul', { class: 'conn-unlinked' });
    for (const j of recent) ul.append(el('li', { text: `${j.label}${j.ref ? ` · ${j.ref}` : ''} · ${T.board.statuses[j.status] ?? j.status}` }));
    if (recent.length) box.append(ul);
    return box;
  }

  return {
    root,
    start() {
      active = true;
      void load();
    },
    stop() {
      active = false;
      if (timer) clearTimeout(timer);
      timer = null;
      body.replaceChildren(); // ما بيضل شي بالشاشة (ولا المفتاح الجديد)
      fresh = null; // المفتاح الجديد ما بيضل بالذاكرة بعد سكر الدرج
    },
  };
}
