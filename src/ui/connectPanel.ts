// قسم «الربط والاستيراد» بالدرج: المفاتيح (بتنحفظ مشفّرة وما بترجع) + مصادر الاستيراد (معاينة، ربط أعمدة، تشغيل، رفض). كله DOM وأحداث، بدون رسم بالإطار.
// ما بيطلب شي من الخادم إلا لما الدرج مفتوح (start/stop)؛ وأثناء تشغيلة شغّالة بيسأل عن المصادر بس، ومرة وحدة عند الانتهاء بيجيب الباقي.
import { T } from '../i18n/ar';
import { el } from './dom';
import { FILE_MAX, parseServiceAccount } from './serviceAccount';

interface KeyRow {
  name: string;
  secret: boolean;
  set: boolean;
  readable?: boolean;
  value?: string;
  hint?: string; // معلومة غير سرية (إيميل حساب الخدمة)
}
interface RunInfo {
  id: string;
  state: string;
  in: number;
  stored: number;
  updated: number;
  unchanged: number;
  refused: number;
  blank: number;
  skippedHead: number;
  error: string | null;
}
interface Source {
  id: string;
  entity: string;
  fileId: string;
  tab: string | null;
  mapping: Record<string, string | number>;
  active: boolean;
  lastRun: RunInfo | null;
}
interface Preview {
  headers: string[];
  mapped: Record<string, string | null>;
  missing: string[];
  rowCount: number;
  skippedHead: number;
}
interface Sources {
  sources: Source[];
  entities: Record<string, string[]>;
}

export interface ConnectPanel {
  root: HTMLElement;
  start: () => void;
  stop: () => void;
}

const POLL_MS = 2000; // تقني: كل كم نسأل عن تشغيلة شغّالة (حدث واجهة، مش إطار)
const REFUSALS_SHOWN = 100; // تقني: كم صف رفض بنعرض
const MISSING_PREFIX = 'missing:';

async function call<R>(method: string, path: string, body?: unknown): Promise<{ status: number; body: R | null }> {
  try {
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body), credentials: 'same-origin' });
    const json = (await r.json().catch(() => null)) as R | null;
    // a read that failed carries an error sentence, not the data: the screen must never take it for the data (it would throw halfway through drawing)
    return { status: r.status, body: method === 'GET' && !r.ok ? null : json };
  } catch {
    return { status: 0, body: null };
  }
}

/** رسالة عربية لأي كود؛ ما بنطلّع كود إنجليزي خام للشاشة. */
const errText = (code: string | undefined): string => (code ? (T.connect.errors[code] ?? T.connect.keyErrors[code] ?? T.connect.failed) : T.connect.failed);
const runError = (e: string): string => (e.startsWith(MISSING_PREFIX) ? `${T.connect.errors.missing} (${e.slice(MISSING_PREFIX.length).split(',').map((f) => T.connect.fields[f] ?? f).join('، ')})` : errText(e));

interface SyncRun {
  id: string;
  state: string;
  in: number;
  stored: number;
  updated: number;
  unchanged: number;
  refused: number;
  linked: number;
  from: string;
  to: string;
  error: string | null;
}
interface CodeStats {
  rows: number;
  ads: number;
  rowsWithCode: number;
  distinctCodes: number;
  codesInBank: number;
  linkedRows: number;
  bankVideos: number;
  sampleNoMatch: { code: string; days: number }[];
  sampleBank: string[];
  nameAds?: number;
  nameKeyAds?: number;
  nameUnknownProduct?: number;
  sampleNameKeys?: string[];
  sampleUnparsed?: string[];
}
interface SyncData {
  codes?: CodeStats | null;
  runs: SyncRun[];
  counts: { rows: number; unlinked: number } | null;
  ads: { adName: string; days: number; spend: number; orders: number }[];
}

const CHECK_SHOWN = 12; // عدد أسماء الملفات اللي بنعرضها بفحص القراءة
const UNLINKED_SHOWN = 20; // عدد الإعلانات بلا فيديو اللي بنعرضها بالشاشة

export function buildConnectPanel(): ConnectPanel {
  const root = el('section', { class: 'g open connect' }, el('div', { class: 'g-head static' }, el('span', { text: T.connect.title })));
  const body = el('div', { class: 'g-body' }, el('p', { class: 'hint', role: 'status', text: T.connect.loading })); // قبل أول رد: كلمة، مش صفحة فاضية
  root.append(body);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let keys: KeyRow[] = [];
  let data: Sources = { sources: [], entities: {} };
  let counts: Record<string, number> | null = null;
  const previews = new Map<string, Preview>();
  const refusalsOpen = new Set<string>(); // معرّفات المصادر المفتوحة قائمة رفضها
  const refusalCache = new Map<string, { rows: { row: number; reason: string; detail: string }[]; total: number }>(); // مرة لكل تشغيلة
  const notes = new Map<string, string>(); // رسائل الخطأ بتبقى بعد إعادة الرسم
  let sync: SyncData = { runs: [], counts: null, ads: [] };
  let failedLoad = false; // آخر قراءة كاملة فشل منها شي

  const typing = (): boolean => {
    const a = document.activeElement;
    return !!a && body.contains(a) && (a.tagName === 'INPUT' || a.tagName === 'SELECT');
  };
  const syncing = (): boolean => sync.runs[0]?.state === 'running';
  const running = (): boolean => data.sources.some((s) => s.lastRun?.state === 'running') || syncing();

  function schedule(): void {
    if (timer) clearTimeout(timer);
    timer = active && running() ? setTimeout(() => void poll(), POLL_MS) : null;
  }

  /** كل شي (مفاتيح، مصادر، عدّادات): عند الفتح وبعد أي إجراء. */
  async function loadAll(): Promise<void> {
    const [k, s, c, sr] = await Promise.all([call<{ keys: KeyRow[] }>('GET', '/api/vault'), call<Sources>('GET', '/api/import/sources'), call<Record<string, number>>('GET', '/api/import/counts'), call<{ runs: SyncRun[]; counts: SyncData['counts'] }>('GET', '/api/sync/runs?limit=1')]);
    if (sr.body) {
      // قائمة الإعلانات بلا فيديو: بنجيبها بس لو في منها (وأول 20 بس، هاد اللي بنعرضه)؛ لو فشلت بنبقي القديمة
      const su = sr.body.counts && sr.body.counts.unlinked > 0 ? await call<{ ads: SyncData['ads'] }>('GET', `/api/sync/unlinked?limit=${UNLINKED_SHOWN}`) : null;
      const cs = sr.body.counts && sr.body.counts.rows > 0 ? await call<{ codes: CodeStats }>('GET', '/api/sync/codes') : null; // تشخيص الربط
      sync = { runs: sr.body.runs, counts: sr.body.counts, codes: cs?.body?.codes ?? null, ads: sr.body.counts?.unlinked ? (su?.body?.ads ?? sync.ads) : [] };
    } else sync = { runs: [], counts: null, ads: [] }; // ما قدرنا نقرا: ما نظل نظن إنها شغّالة
    failedLoad = !(k.body && s.body && c.body && sr.body); // أي قراءة فشلت: بنحكي، ما بنخلّيها تبين «ما في شي»
    if (k.body) keys = k.body.keys;
    if (s.body) data = s.body;
    counts = c.body;
    render();
    schedule();
  }
  /** أثناء تشغيلة شغّالة: المصادر بس (فيها آخر تشغيلة). عند الانتهاء مرة وحدة نجيب الباقي. */
  async function poll(): Promise<void> {
    if (!active || document.hidden) return schedule();
    const was = running();
    const [s, sr] = await Promise.all([call<Sources>('GET', '/api/import/sources'), syncing() ? call<{ runs: SyncRun[]; counts?: SyncData['counts'] }>('GET', '/api/sync/runs?limit=1&counts=0') : Promise.resolve(null)]);
    if (s.body) data = s.body;
    if (sr?.body) sync = { ...sync, runs: sr.body.runs };
    if (was && !running()) return void loadAll();
    render();
    schedule();
  }

  function render(): void {
    if (typing()) return; // ما نقطع على المستخدم وهو بيكتب (الجدولة بتكمّل لحالها)
    body.replaceChildren(...(failedLoad ? [el('p', { class: 'hint warn', role: 'status', text: T.connect.loadFailed })] : []), keysBox(keys), syncBox(), sourcesBox());
  }

  function keysBox(list: KeyRow[]): HTMLElement {
    const box = el('div', { class: 'conn-keys' }, el('h4', { text: T.connect.keysTitle }), el('p', { class: 'hint', text: T.connect.keysHelp }));
    for (const key of list) {
      const input = el('input', { type: key.secret ? 'password' : 'text', dir: 'ltr', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, 'aria-label': T.connect.keyNames[key.name] ?? key.name, placeholder: key.secret ? (key.set ? '••••••••' : '') : '' });
      if (!key.secret && key.value) input.value = key.value;
      const status = el('span', { class: 'hint', role: 'status', text: notes.get(`key:${key.name}`) ?? '' });
      const save = el('button', { class: 'ghost', type: 'button', text: T.connect.save });
      let pick: HTMLButtonElement | null = null;
      const put = async (value: string, okNote = ''): Promise<boolean> => {
        save.disabled = true;
        if (pick) pick.disabled = true;
        const r = await call<{ error?: string }>('PUT', `/api/vault/${key.name}`, { value });
        save.disabled = false;
        if (pick) pick.disabled = false;
        status.textContent = r.status === 200 ? T.connect.saved : errText(r.body?.error);
        if (r.status === 200) {
          input.value = '';
          notes.set(`key:${key.name}`, `${T.connect.saved}${okNote}`); // الرسم بيتعاد بعد التحميل: الرسالة بتضل من notes
          await loadAll();
        }
        return r.status === 200;
      };
      save.addEventListener('click', async () => {
        let value = input.value.trim();
        if (!value) return;
        if (key.name === 'google.serviceAccount') {
          const p = parseServiceAccount(value);
          if (p.ok) value = p.value; // بس اللي بنحتاجه (الحد الأقصى لحجم الطلب)
        }
        await put(value);
      });
      // «ارفع ملف JSON»: بيقرا الملف بالمتصفح وبيتأكد إنه مفتاح حساب خدمة، وبيحفظه بنفس الطريق المشفّر. ما بيظهر منه إلا الإيميل.
      let upload: HTMLElement | null = null;
      if (key.name === 'google.serviceAccount') {
        const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': T.connect.uploadJson });
        file.addEventListener('change', async () => {
          const f = file.files?.[0];
          file.value = ''; // نفس الملف ممكن ينرفع مرتين
          if (!f) return;
          if (f.size > FILE_MAX) {
            status.textContent = T.connect.uploadErrors.too_big ?? T.connect.failed;
            return;
          }
          const p = parseServiceAccount(await f.text().catch(() => ''));
          if (!p.ok) {
            status.textContent = T.connect.uploadErrors[p.reason] ?? T.connect.failed;
            return;
          }
          await put(p.value, ` · ${p.email}`);
        });
        const probe = el('button', { class: 'ghost', type: 'button', text: T.connect.check.run, disabled: !key.set || key.readable === false });
        probe.addEventListener('click', async () => {
          probe.disabled = true;
          probe.textContent = T.connect.check.running;
          const r = await call<{ error?: string; files?: { name: string }[]; firstSheet?: { name: string; tab: string | null; headers: string[] } | null }>('POST', '/api/connect/check', {});
          const C = T.connect.check;
          if (r.status !== 200 || !r.body?.files) notes.set('check', errText(r.body?.error));
          else {
            const n = r.body.files.length;
            const lines = [n ? C.files(n, r.body.files.slice(0, CHECK_SHOWN).map((f) => f.name).join('، ')) : C.none];
            const fs = r.body.firstSheet;
            if (fs) lines.push(C.sheet(fs.name, fs.tab ?? ''), `${C.headers}: ${fs.headers.length ? fs.headers.join(' | ') : C.noHeaders}`);
            else if (n) lines.push(C.noSheet);
            notes.set('check', lines.join('\n'));
          }
          void loadAll();
        });
        pick = el('button', { class: 'ghost', type: 'button', text: T.connect.uploadJson });
        const btn = pick;
        btn.addEventListener('click', () => file.click());
        upload = el('span', {}, btn, file, probe);
      }
      const rm = el('button', { class: 'ghost', type: 'button', text: T.connect.remove });
      rm.addEventListener('click', async () => {
        await call('DELETE', `/api/vault/${key.name}`);
        void loadAll();
      });
      const unreadable = key.set && key.readable === false;
      box.append(el('div', { class: 'conn-key' }, el('label', {}, el('span', { text: T.connect.keyNames[key.name] ?? key.name }), el('b', { class: key.set && !unreadable ? 'ok' : 'warn', text: ` ${unreadable ? T.connect.keyUnreadable : key.set ? T.connect.set : T.connect.missing}` })), input, save, upload, key.set ? rm : null, key.name === 'google.serviceAccount' && notes.get('check') ? el('p', { class: 'hint check-out', text: notes.get('check') }) : null, key.hint && key.set && !unreadable ? el('p', { class: 'hint', dir: 'ltr', text: `${T.connect.serviceEmail}: ${key.hint}` }) : null, status));
    }
    return box;
  }

  function syncBox(): HTMLElement {
    const S = T.connect.sync;
    const last = sync.runs[0];
    const status = el('p', { class: 'hint', role: 'status', text: notes.get('sync') ?? '' });
    const go = el('button', { class: 'ghost', type: 'button', text: syncing() ? S.running : S.run, disabled: running() });
    go.addEventListener('click', async () => {
      go.disabled = true; // نقرة وحدة (الثانية كانت بتطلع «شغّالة» كأنها خطأ)
      const r = await call<{ error?: string }>('POST', '/api/sync/run', {});
      notes.set('sync', r.status === 202 ? '' : (S.errors[r.body?.error ?? ''] ?? T.connect.failed));
      await loadAll();
    });
    const box = el('div', { class: 'conn-sync' }, el('h4', { text: S.title }), el('p', { class: 'hint', text: S.help }), go, status);
    if (sync.counts) box.append(el('p', { class: 'hint', text: `${S.rows}: ${sync.counts.rows} · ${S.unlinked}: ${sync.counts.unlinked}` }));
    if (sync.codes) {
      const c = sync.codes;
      box.append(el('p', { class: 'hint', text: S.codesLine(c.rowsWithCode, c.distinctCodes, c.codesInBank, c.bankVideos) }));
      if (c.sampleNoMatch.length) box.append(el('p', { class: 'hint', dir: 'ltr', text: `${S.codesNoMatch}: ${c.sampleNoMatch.map((x) => x.code).join(S.comma)}` }));
      if (c.nameAds) box.append(el('p', { class: 'hint', text: S.nameLine(c.nameAds, c.nameKeyAds ?? 0, c.nameUnknownProduct ?? 0) }));
      if (c.sampleNameKeys?.length) box.append(el('p', { class: 'hint', dir: 'ltr', text: `${S.nameKeys}: ${c.sampleNameKeys.join(S.comma)}` }));
      if (c.sampleUnparsed?.length) box.append(el('p', { class: 'hint', dir: 'ltr', text: `${S.nameUnparsed}: ${c.sampleUnparsed.join(S.comma)}` }));
      if (c.sampleBank.length) box.append(el('p', { class: 'hint', dir: 'ltr', text: `${S.codesBank}: ${c.sampleBank.join(S.comma)}` }));
    }
    if (!last) box.append(el('p', { class: 'hint', text: S.none }));
    else {
      const stats = Object.entries(S.stats).map(([k, v]) => `${v} ${(last as unknown as Record<string, number>)[k] ?? 0}`).join(' · ');
      box.append(el('p', { class: 'hint', text: `${S.last}: ${last.from} → ${last.to} · ${stats} · ${S.linked} ${last.linked}` }));
      if (last.state === 'failed') box.append(el('p', { class: 'hint err', text: S.errors[last.error ?? ''] ?? T.connect.failed }));
    }
    if (sync.counts && sync.counts.unlinked > 0) {
      box.append(el('h5', { text: S.unlinked }));
      const ul = el('ul', { class: 'conn-unlinked' });
      for (const a of sync.ads) ul.append(el('li', { text: `${a.adName} · ${a.days} ${S.days} · ${a.orders}` }));
      box.append(ul);
    } else if (last) box.append(el('p', { class: 'hint', text: S.noUnlinked }));
    return box;
  }

  function sourcesBox(): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: T.connect.importTitle }), el('p', { class: 'hint', text: T.connect.importHelp }));
    if (counts) box.append(el('p', { class: 'hint', text: Object.entries(T.connect.counts).map(([k, v]) => `${v} ${counts?.[k] ?? 0}`).join(' · ') }));
    if (!data.sources.length) box.append(el('p', { class: 'hint', text: T.connect.noSources }));
    for (const src of data.sources) {
      const last = src.lastRun;
      const status = el('p', { class: 'hint', role: 'status', text: notes.get(src.id) ?? '' });
      const pv = el('button', { class: 'ghost', type: 'button', text: T.connect.preview });
      const go = el('button', { class: 'ghost', type: 'button', text: T.connect.run, disabled: running() });
      pv.addEventListener('click', async () => {
        const r = await call<Preview & { error?: string }>('POST', `/api/import/sources/${src.id}/preview`);
        if (r.status === 200 && r.body) {
          previews.set(src.id, r.body);
          notes.delete(src.id);
        } else notes.set(src.id, errText(r.body?.error));
        render();
      });
      go.addEventListener('click', async () => {
        go.disabled = true;
        const r = await call<{ error?: string }>('POST', `/api/import/sources/${src.id}/run`);
        if (r.status !== 202) notes.set(src.id, errText(r.body?.error));
        else notes.delete(src.id);
        void loadAll();
      });
      const row = el('div', { class: 'conn-source' }, el('div', { class: 'conn-line' }, el('b', { text: src.id }), el('span', { text: ` · ${T.connect.entities[src.entity] ?? src.entity}${src.tab ? ` · ${src.tab}` : ''}` }), pv, go), status);
      if (last) {
        const bits = [`${T.connect.lastRun}: ${T.connect.states[last.state] ?? last.state}`, last.state === 'running' ? T.connect.running : T.connect.runLine(last)];
        if (last.skippedHead) bits.push(T.connect.skipped(last.skippedHead));
        if (last.error) bits.push(runError(last.error));
        row.append(el('p', { class: 'hint', text: bits.join(' · ') }));
        if (last.refused) {
          const rb = el('button', { class: 'ghost', type: 'button', text: `${T.connect.refused} (${last.refused})` });
          rb.addEventListener('click', async () => {
            if (refusalsOpen.has(src.id)) refusalsOpen.delete(src.id);
            else {
              refusalsOpen.add(src.id);
              if (!refusalCache.has(last.id)) {
                const r = await call<{ refusals: { row: number; reason: string; detail: string }[]; total: number }>('GET', `/api/import/runs/${last.id}/refusals?limit=${REFUSALS_SHOWN}`);
                if (r.body) refusalCache.set(last.id, { rows: r.body.refusals, total: r.body.total });
              }
            }
            render();
          });
          row.append(rb);
          const cached = refusalCache.get(last.id);
          if (refusalsOpen.has(src.id) && cached) row.append(refusalList(cached));
        }
      }
      const p = previews.get(src.id);
      if (p) row.append(previewBox(src, p, data.entities[src.entity] ?? []));
      box.append(row);
    }
    box.append(addSourceForm(data.entities));
    return box;
  }

  function refusalList(c: { rows: { row: number; reason: string; detail: string }[]; total: number }): HTMLElement {
    const ul = el('ul', { class: 'conn-refusals' });
    for (const x of c.rows) ul.append(el('li', {}, el('bdi', { dir: 'ltr', text: `#${x.row}` }), ` ${T.connect.reasons[x.reason] ?? T.connect.reasons.refused}${x.detail ? ' · ' : ''}`, x.detail ? el('bdi', { dir: 'ltr', text: x.detail }) : null));
    return el('div', {}, el('p', { class: 'hint', text: T.connect.showing(c.rows.length, c.total) }), ul);
  }

  function previewBox(src: Source, p: Preview, fields: string[]): HTMLElement {
    const head = `${T.connect.rows(p.rowCount)}${p.skippedHead ? ` · ${T.connect.skipped(p.skippedHead)}` : ''}${p.missing.length ? ` · ${T.connect.missingFields}: ${p.missing.map((m) => T.connect.fields[m] ?? m).join('، ')}` : ''}`;
    const box = el('div', { class: 'conn-preview' }, el('p', { class: 'hint', text: head }));
    const selects = new Map<string, HTMLSelectElement>();
    for (const f of fields) {
      const sel = el('select', { 'aria-label': T.connect.fields[f] ?? f });
      sel.append(el('option', { value: '', text: T.connect.noColumn }));
      for (const h of p.headers) if (h) sel.append(el('option', { value: h, text: h }));
      sel.value = p.mapped[f] ?? '';
      selects.set(f, sel);
      box.append(el('label', { class: 'conn-map' }, el('span', { text: T.connect.fields[f] ?? f }), sel));
    }
    const save = el('button', { class: 'ghost', type: 'button', text: T.connect.saveMapping });
    save.addEventListener('click', async () => {
      const mapping: Record<string, string | number> = {};
      if (typeof src.mapping.headerRow === 'number') mapping.headerRow = src.mapping.headerRow; // ما نفقد سطر العناوين المحدّد يدوياً
      for (const [f, sel] of selects) if (sel.value) mapping[f] = sel.value;
      const r = await call<{ error?: string }>('PUT', `/api/import/sources/${src.id}`, { entity: src.entity, file: src.fileId, tab: src.tab ?? undefined, mapping });
      if (r.status === 200) previews.delete(src.id);
      else notes.set(src.id, errText(r.body?.error));
      void loadAll();
    });
    box.append(save);
    return box;
  }

  function addSourceForm(entities: Record<string, string[]>): HTMLElement {
    const id = el('input', { type: 'text', dir: 'ltr', placeholder: T.connect.sourceId, 'aria-label': T.connect.sourceId, autocomplete: 'off', autocapitalize: 'none' });
    const ent = el('select', { 'aria-label': T.connect.importTitle });
    for (const k of Object.keys(entities)) ent.append(el('option', { value: k, text: T.connect.entities[k] ?? k }));
    const file = el('input', { type: 'url', dir: 'ltr', placeholder: T.connect.fileLink, 'aria-label': T.connect.fileLink, autocomplete: 'off' });
    const tab = el('input', { type: 'text', placeholder: T.connect.tab, 'aria-label': T.connect.tab, autocomplete: 'off' });
    const status = el('span', { class: 'hint', role: 'status' });
    const add = el('button', { class: 'ghost', type: 'button', text: T.connect.addSource });
    add.addEventListener('click', async () => {
      const r = await call<{ error?: string }>('PUT', `/api/import/sources/${id.value.trim()}`, { entity: ent.value, file: file.value.trim(), tab: tab.value.trim() || undefined, mapping: {} });
      status.textContent = r.status === 200 || r.status === 201 ? T.connect.saved : errText(r.body?.error);
      if (r.status === 200 || r.status === 201) void loadAll();
    });
    return el('div', { class: 'conn-add' }, id, ent, file, tab, add, status);
  }

  return {
    root,
    start: () => {
      if (active) return;
      active = true;
      void loadAll();
    },
    stop: () => {
      active = false;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
