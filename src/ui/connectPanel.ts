// قسم «الربط والاستيراد» بالدرج: المفاتيح (بتنحفظ مشفّرة وما بترجع) + مصادر الاستيراد (معاينة، ربط أعمدة، تشغيل، رفض). كله DOM وأحداث، بدون رسم بالإطار.
import { T } from '../i18n/ar';
import { el } from './dom';

interface KeyRow {
  name: string;
  secret: boolean;
  set: boolean;
  value?: string;
}
interface Source {
  id: string;
  entity: string;
  fileId: string;
  tab: string | null;
  mapping: Record<string, string | number>;
  active: boolean;
}
interface Run {
  id: string;
  sourceId: string;
  state: string;
  in: number;
  stored: number;
  updated: number;
  unchanged: number;
  refused: number;
  blank: number;
  error: string | null;
}
interface Preview {
  headers: string[];
  mapped: Record<string, string | null>;
  missing: string[];
  rowCount: number;
}

const POLL_MS = 2000; // تقني: كل كم نسأل عن تشغيلة شغّالة (حدث واجهة، مش إطار)

async function call<R>(method: string, path: string, body?: unknown): Promise<{ status: number; body: R | null }> {
  try {
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? (method === 'GET' ? undefined : '{}') : JSON.stringify(body), credentials: 'same-origin' });
    return { status: r.status, body: (await r.json().catch(() => null)) as R | null };
  } catch {
    return { status: 0, body: null };
  }
}

const errText = (code: string | undefined): string => (code ? (T.connect.errors[code] ?? T.connect.keyErrors[code] ?? code) : T.connect.failed);

export function buildConnectPanel(): HTMLElement {
  const root = el('section', { class: 'g open connect' }, el('div', { class: 'g-head static' }, el('span', { text: T.connect.title })));
  const body = el('div', { class: 'g-body' });
  root.append(body);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const previews = new Map<string, Preview>();
  const refusalsOpen = new Map<string, string>();
  const notes = new Map<string, string>(); // رسائل الخطأ بتبقى بعد إعادة الرسم

  async function draw(): Promise<void> {
    const [k, s, r, c] = await Promise.all([
      call<{ keys: KeyRow[] }>('GET', '/api/vault'),
      call<{ sources: Source[]; entities: Record<string, string[]> }>('GET', '/api/import/sources'),
      call<{ runs: Run[] }>('GET', '/api/import/runs?limit=50'),
      call<Record<string, number>>('GET', '/api/import/counts'),
    ]);
    if (!k.body || !s.body) return;
    const active = document.activeElement;
    if (active && body.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'SELECT')) return; // ما نقطع على المستخدم وهو بيكتب
    body.replaceChildren(keysBox(k.body.keys), sourcesBox(s.body.sources, s.body.entities, r.body?.runs ?? [], c.body));
    if ((r.body?.runs ?? []).some((x) => x.state === 'running')) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void draw(), POLL_MS);
    }
  }

  function keysBox(keys: KeyRow[]): HTMLElement {
    const box = el('div', { class: 'conn-keys' }, el('h4', { text: T.connect.keysTitle }), el('p', { class: 'hint', text: T.connect.keysHelp }));
    for (const key of keys) {
      const input = el('input', { type: key.secret ? 'password' : 'text', dir: 'ltr', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, 'aria-label': T.connect.keyNames[key.name] ?? key.name, placeholder: key.secret ? (key.set ? '••••••••' : '') : '' });
      if (!key.secret && key.value) input.value = key.value;
      const status = el('span', { class: 'hint', role: 'status' });
      const save = el('button', { class: 'ghost', type: 'button', text: T.connect.save });
      save.addEventListener('click', async () => {
        let value = input.value.trim();
        if (!value) return;
        if (key.name === 'google.serviceAccount') {
          try {
            const j = JSON.parse(value) as Record<string, unknown>;
            value = JSON.stringify({ type: j.type, client_email: j.client_email, private_key: j.private_key }); // بس اللي بنحتاجه (الحد الأقصى لحجم الطلب)
          } catch {
            /* الخادم بيرفض بسبب واضح */
          }
        }
        save.disabled = true;
        const r = await call<{ error?: string }>('PUT', `/api/vault/${key.name}`, { value });
        save.disabled = false;
        status.textContent = r.status === 200 ? T.connect.saved : errText(r.body?.error);
        if (r.status === 200) {
          input.value = '';
          void draw();
        }
      });
      const rm = el('button', { class: 'ghost', type: 'button', text: T.connect.remove });
      rm.addEventListener('click', async () => {
        await call('DELETE', `/api/vault/${key.name}`);
        void draw();
      });
      box.append(el('div', { class: 'conn-key' }, el('label', {}, el('span', { text: T.connect.keyNames[key.name] ?? key.name }), el('b', { class: key.set ? 'ok' : 'warn', text: ` ${key.set ? T.connect.set : T.connect.missing}` })), input, save, key.set ? rm : null, status));
    }
    return box;
  }

  function sourcesBox(sources: Source[], entities: Record<string, string[]>, runs: Run[], counts: Record<string, number> | null): HTMLElement {
    const box = el('div', { class: 'conn-src' }, el('h4', { text: T.connect.importTitle }), el('p', { class: 'hint', text: T.connect.importHelp }));
    if (counts) box.append(el('p', { class: 'hint', text: Object.entries(T.connect.counts).map(([k, v]) => `${v} ${counts[k] ?? 0}`).join(' · ') }));
    if (!sources.length) box.append(el('p', { class: 'hint', text: T.connect.noSources }));
    for (const src of sources) {
      const last = runs.find((x) => x.sourceId === src.id);
      const status = el('p', { class: 'hint', role: 'status', text: notes.get(src.id) ?? '' });
      const pv = el('button', { class: 'ghost', type: 'button', text: T.connect.preview });
      const go = el('button', { class: 'ghost', type: 'button', text: T.connect.run });
      pv.addEventListener('click', async () => {
        const r = await call<Preview & { error?: string }>('POST', `/api/import/sources/${src.id}/preview`);
        if (r.status === 200 && r.body) {
          previews.set(src.id, r.body);
          notes.delete(src.id);
        } else notes.set(src.id, errText(r.body?.error));
        void draw();
      });
      go.addEventListener('click', async () => {
        go.disabled = true;
        const r = await call<{ error?: string }>('POST', `/api/import/sources/${src.id}/run`);
        if (r.status !== 202) notes.set(src.id, errText(r.body?.error));
        else notes.delete(src.id);
        void draw();
      });
      const row = el('div', { class: 'conn-source' }, el('div', { class: 'conn-line' }, el('b', { text: src.id }), el('span', { text: ` · ${T.connect.entities[src.entity] ?? src.entity}${src.tab ? ` · ${src.tab}` : ''}` }), pv, go), status);
      if (last) {
        row.append(el('p', { class: 'hint', text: `${T.connect.lastRun}: ${T.connect.states[last.state] ?? last.state}${last.state === 'running' ? ` · ${T.connect.running}` : ` · ${T.connect.runLine(last)}`}${last.error ? ` · ${errText(last.error.replace(/^missing:.*/, 'missing'))}${last.error.startsWith('missing:') ? ` (${last.error.slice(8)})` : ''}` : ''}` }));
        if (last.refused) {
          const rb = el('button', { class: 'ghost', type: 'button', text: `${T.connect.refused} (${last.refused})` });
          rb.addEventListener('click', async () => {
            if (refusalsOpen.get(src.id)) refusalsOpen.delete(src.id);
            else refusalsOpen.set(src.id, last.id);
            void draw();
          });
          row.append(rb);
          if (refusalsOpen.get(src.id) === last.id) row.append(refusalList(last.id));
        }
      }
      const p = previews.get(src.id);
      if (p) row.append(previewBox(src, p, entities[src.entity] ?? []));
      box.append(row);
    }
    box.append(addSourceForm(entities));
    return box;
  }

  function refusalList(runId: string): HTMLElement {
    const ul = el('ul', { class: 'conn-refusals' });
    void call<{ refusals: { row: number; reason: string; detail: string }[] }>('GET', `/api/import/runs/${runId}/refusals?limit=100`).then((r) => {
      for (const x of r.body?.refusals ?? []) ul.append(el('li', {}, el('bdi', { dir: 'ltr', text: `#${x.row}` }), ` ${T.connect.reasons[x.reason] ?? x.reason}${x.detail ? ' · ' : ''}`, x.detail ? el('bdi', { dir: 'ltr', text: x.detail }) : null));
    });
    return ul;
  }

  function previewBox(src: Source, p: Preview, fields: string[]): HTMLElement {
    const box = el('div', { class: 'conn-preview' }, el('p', { class: 'hint', text: `${T.connect.rows(p.rowCount)}${p.missing.length ? ` · ${T.connect.missingFields}: ${p.missing.map((m) => T.connect.fields[m] ?? m).join('، ')}` : ''}` }));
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
      for (const [f, sel] of selects) if (sel.value) mapping[f] = sel.value;
      const r = await call<{ error?: string }>('PUT', `/api/import/sources/${src.id}`, { entity: src.entity, file: src.fileId, tab: src.tab ?? undefined, mapping });
      if (r.status === 200) previews.delete(src.id);
      void draw();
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
      if (r.status === 200 || r.status === 201) void draw();
    });
    return el('div', { class: 'conn-add' }, id, ent, file, tab, add, status);
  }

  void draw();
  return root;
}
