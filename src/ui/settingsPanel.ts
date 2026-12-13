// درج الإعدادات: بيتبنى من المخطط (schema.ts)، فأي قيمة جديدة بتظهر لحالها.
import { DEFS, GROUPS, type Def, type GroupId } from '../settings/schema';
import { CATALOG } from '../settings/catalog';
import type { SettingsStore } from '../settings/store';
import { T } from '../i18n/ar';
import { clear, el } from './dom';
import { buildConnectPanel, type ConnectPanel } from './connectPanel';
import { buildBoardPanel, type BoardPanel } from './boardPanel';
import { buildHubPanel, type HubPanel } from './hubPanel';

export interface ServerSetting {
  key: string;
  value: number;
  default: number;
  min: number;
  max: number;
}

export interface OwnAccount {
  platform: string;
  handle: string;
}
export interface OwnPagesApi {
  /** يرجّع القائمة المحدّثة، أو null لو فشل */
  save: (platform: string, handle: string, isOwn: boolean) => Promise<OwnAccount[] | null>;
}

export interface SettingsHooks {
  store: SettingsStore;
  sound: (kind: string, on: boolean, extra?: number) => void;
}

export class SettingsPanel {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private store: SettingsStore;
  private h: SettingsHooks;
  private openGroup: GroupId | null = 'libs';
  private account: string | null = null;
  private ownPages: OwnAccount[] | null = null;
  private ownApi: OwnPagesApi | null = null;
  private connect: ConnectPanel | null = null;
  private board: BoardPanel | null = null;
  private hub: HubPanel | null = null;
  private server: ServerSetting[] | null = null;
  private saveServer: ((key: string, value: number) => Promise<boolean>) | null = null;
  onClose: () => void = () => {};

  constructor(h: SettingsHooks) {
    this.h = h;
    this.store = h.store;
    const close = el('button', { class: 'x', type: 'button', 'aria-label': T.close, text: '✕' });
    close.addEventListener('click', () => this.onClose());
    this.body = el('div', { class: 'p-body s-body' });
    this.root = el('aside', { class: 'drawer', 'aria-label': T.allSettings, 'aria-hidden': 'true', inert: true }, el('header', { class: 'p-head' }, el('div', { class: 'p-ht' }, el('div', { class: 'p-kind', text: T.settings }), el('div', { class: 'p-title', text: T.allSettings })), close), this.body);
    this.draw();
    this.store.subscribe((key) => {
      if (this.root.classList.contains('open') && !this.root.contains(document.activeElement)) this.sync(key);
    });
  }

  show(): void {
    this.root.classList.add('open');
    this.root.removeAttribute('inert');
    this.root.setAttribute('aria-hidden', 'false');
    this.sync();
    this.connect?.start();
    this.board?.start();
    this.hub?.start();
  }
  hide(): void {
    this.root.classList.remove('open');
    this.root.setAttribute('inert', '');
    this.root.setAttribute('aria-hidden', 'true');
    this.connect?.stop();
    this.board?.stop();
    this.hub?.stop();
  }
  get open(): boolean {
    return this.root.classList.contains('open');
  }

  private sync(_key?: string): void {
    // أبسط وأضمن: رسم من جديد لما تتغير القيم من برّا (مفاتيح الشريط)
    const st = this.body.scrollTop;
    this.draw();
    this.body.scrollTop = st;
  }

  private draw(): void {
    clear(this.body);
    const order: GroupId[] = ['libs', ...GROUPS.map((g) => g.id).filter((g) => g !== 'libs')];
    for (const gid of order) {
      const g = GROUPS.find((x) => x.id === gid);
      if (!g) continue;
      const defs = DEFS.filter((d) => d.group === gid);
      if (!defs.length) continue;
      const open = this.openGroup === gid;
      const head = el('button', { class: 'g-head', type: 'button', 'aria-expanded': String(open) }, el('span', { text: g.label }), el('i', { 'aria-hidden': 'true' }));
      head.addEventListener('click', () => {
        this.openGroup = open ? null : gid;
        this.sync();
      });
      const sec = el('section', { class: `g${open ? ' open' : ''}` }, head);
      if (open) {
        const content = el('div', { class: 'g-body' });
        if (gid === 'libs') content.append(this.libChips());
        else for (const d of defs) content.append(this.control(d));
        const reset = el('button', { class: 'ghost', type: 'button', text: T.resetGroup });
        reset.addEventListener('click', () => {
          this.store.reset(defs.map((d) => d.key));
          this.sync();
        });
        content.append(reset);
        sec.append(content);
      }
      this.body.append(sec);
    }
    if (this.ownPages && this.ownApi) this.body.append(this.ownBox(this.ownPages, this.ownApi));
    if (this.connect) this.body.append(this.connect.root);
    if (this.board) this.body.append(this.board.root);
    if (this.hub) this.body.append(this.hub.root);
    if (this.server && this.saveServer) this.body.append(this.serverBox(this.server, this.saveServer));
    if (this.account) this.body.append(this.accountBox(this.account));
  }

  /** إعدادات الخادم (جدول settings): بتظهر لأحمد بعد الدخول، والحفظ بيغيّر السلوك فوراً بدون نشر. */
  setServer(list: ServerSetting[] | null, save: ((key: string, value: number) => Promise<boolean>) | null): void {
    this.server = list;
    this.saveServer = save;
    if (!this.root.contains(document.activeElement)) this.sync();
  }

  /** «الربط والاستيراد»: بيظهر لأحمد بعد الدخول (بيبنيه مرة وحدة، وبيتحدّث لحاله). */
  enableConnect(on: boolean): void {
    if (!on) {
      this.connect?.stop();
      this.board?.stop();
      this.hub?.stop();
    }
    this.connect = on ? (this.connect ?? buildConnectPanel()) : null;
    this.board = on ? (this.board ?? buildBoardPanel()) : null;
    this.hub = on ? (this.hub ?? buildHubPanel()) : null;
    if (on && this.open) {
      this.connect?.start();
      this.board?.start();
      this.hub?.start();
    }
    if (!this.root.contains(document.activeElement)) this.sync();
  }

  /** «صفحاتي»: الحسابات اللي ممنوع نجيب منها روابط (قرار 7). بتتعبّى مرة وحدة وبتتعدّل من هون. */
  setOwnPages(list: OwnAccount[] | null, api: OwnPagesApi | null): void {
    this.ownPages = list;
    this.ownApi = api;
    if (!this.root.contains(document.activeElement)) this.sync();
  }

  private ownBox(list: OwnAccount[], api: OwnPagesApi): HTMLElement {
    const status = el('p', { class: 'hint', role: 'status' });
    const apply = async (platform: string, handle: string, isOwn: boolean): Promise<void> => {
      status.textContent = '';
      const next = await api.save(platform, handle, isOwn);
      if (!next) {
        status.textContent = T.ownPages.failed;
        return;
      }
      this.ownPages = next;
      this.sync();
    };
    const body = el('div', { class: 'g-body' }, el('p', { class: 'hint', text: T.ownPages.help }));
    for (const a of list) {
      const rm = el('button', { class: 'ghost', type: 'button', text: T.ownPages.remove });
      rm.addEventListener('click', () => void apply(a.platform, a.handle, false));
      body.append(el('div', { class: 'own-row' }, el('span', { text: `${T.ownPages.platforms[a.platform] ?? a.platform} · ` }, el('bdi', { dir: 'ltr', text: `@${a.handle}` })), rm));
    }
    if (!list.length) body.append(el('p', { class: 'hint', text: T.ownPages.empty }));
    const sel = el('select', { 'aria-label': T.ownPages.platform });
    for (const [k, v] of Object.entries(T.ownPages.platforms)) sel.append(el('option', { value: k, text: v }));
    const input = el('input', { type: 'text', inputmode: 'text', dir: 'ltr', placeholder: T.ownPages.handlePlaceholder, 'aria-label': T.ownPages.handle, autocapitalize: 'none', autocomplete: 'off' });
    const add = el('button', { class: 'ghost', type: 'button', text: T.ownPages.add });
    add.addEventListener('click', () => {
      const h = input.value.trim();
      if (!h) {
        status.textContent = T.ownPages.needHandle;
        return;
      }
      void apply(sel.value, h, true);
    });
    body.append(el('div', { class: 'own-add' }, sel, input, add), status);
    return el('section', { class: 'g open own' }, el('div', { class: 'g-head static' }, el('span', { text: T.ownPages.title })), body);
  }

  private serverBox(list: ServerSetting[], save: (key: string, value: number) => Promise<boolean>): HTMLElement {
    const body = el('div', { class: 'g-body' });
    for (const s of list) {
      const id = `srv-${s.key}`;
      const input = el('input', { id, type: 'number', inputmode: 'numeric', min: s.min, max: s.max, step: 1, value: s.value, dir: 'ltr' });
      const status = el('span', { class: 'hint', role: 'status' });
      const btn = el('button', { class: 'ghost', type: 'button', text: T.server.save });
      btn.addEventListener('click', async () => {
        const v = Number(input.value);
        if (!Number.isInteger(v) || v < s.min || v > s.max) {
          status.textContent = T.server.range(s.min, s.max);
          return;
        }
        btn.disabled = true;
        const ok = await save(s.key, v);
        if (ok) s.value = v; // نبقي النسخة بالذاكرة مطابقة للخادم (إعادة الرسم ما بترجّع القديم)
        status.textContent = ok ? T.server.saved : T.server.failed;
        btn.disabled = false;
      });
      body.append(el('div', { class: 'srv-row' }, el('label', { for: id, text: T.server.labels[s.key] ?? s.key }), input, btn, status));
    }
    return el('section', { class: 'g open server' }, el('div', { class: 'g-head static' }, el('span', { text: T.server.title })), body);
  }

  /** بعد ما الخادم يقول مين مسجّل دخول (بوضع التجربة المفتوح ما في حساب فما بنرسم شي). */
  setAccount(email: string | null): void {
    this.account = email;
    if (!this.root.contains(document.activeElement)) this.sync(); // ما نعيد الرسم وإيد المستخدم على شي بالدرج
  }

  private accountBox(email: string): HTMLElement {
    const out = el('button', { class: 'ghost', type: 'button', text: T.account.signOut });
    out.addEventListener('click', async () => {
      out.disabled = true;
      try {
        const r = await fetch('/api/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' });
        if (r.ok) return void location.replace('/login');
      } catch {
        /* نفس رسالة الخطأ تحت */
      }
      out.disabled = false;
      out.textContent = T.account.signOutFailed;
    });
    return el('section', { class: 'g open account' }, el('div', { class: 'g-body' }, el('p', { class: 'hint' }, `${T.account.signedInAs} `, el('bdi', { dir: 'ltr', text: email })), out));
  }

  // أنواع المكتبات: نجمة بتشتعل وتنطفي، كل وحدة بنغمتها
  private libChips(): HTMLElement {
    const wrap = el('div', { class: 'libchips' });
    CATALOG.libraries.forEach((l, i) => {
      const key = `lib.${l.id}.visible`;
      const on = this.store.bool(key);
      const color = this.store.str(`color.lib.${l.id}`);
      const b = el('button', { class: `lc${on ? ' on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(on), style: `--c:${color}` }, el('i', { class: 'lc-star', 'aria-hidden': 'true' }), el('span', { text: l.name }));
      b.addEventListener('click', () => {
        const next = !this.store.bool(key);
        this.store.set(key, next);
        this.h.sound('lib', next, i);
        b.classList.toggle('on', next);
        b.setAttribute('aria-checked', String(next));
        b.classList.remove('pop');
        void b.offsetWidth;
        b.classList.add('pop');
      });
      wrap.append(b);
    });
    return wrap;
  }

  private control(d: Def): HTMLElement {
    const id = `s-${d.key.replace(/[^a-z0-9]/gi, '-')}`;
    const lab = el('label', { for: id, text: d.label });
    const row = el('div', { class: `ctl ${d.kind}` });
    const hint = d.hint ? el('small', { class: 'c-hint', text: d.hint }) : null;
    if (d.kind === 'bool') {
      const b = el('button', { id, class: 'tg', type: 'button', role: 'switch', 'aria-checked': String(this.store.bool(d.key)), 'aria-label': d.label }, el('i'));
      b.addEventListener('click', () => {
        const v = !this.store.bool(d.key);
        this.store.set(d.key, v);
        b.setAttribute('aria-checked', String(v));
        this.h.sound(d.key === 'sound.on' ? 'sound' : 'generic', v);
      });
      row.append(lab, b);
    } else if (d.kind === 'range') {
      const out = el('output', { for: id, text: this.fmt(d, this.store.num(d.key)) });
      const inp = el('input', { id, type: 'range', min: d.min, max: d.max, step: d.step, value: this.store.num(d.key) });
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        this.store.set(d.key, v);
        out.textContent = this.fmt(d, v);
      });
      row.append(lab, out, inp);
    } else if (d.kind === 'color') {
      const inp = el('input', { id, type: 'color', value: this.store.str(d.key) });
      inp.addEventListener('input', () => this.store.set(d.key, inp.value));
      row.append(lab, inp);
    } else {
      const sel = el('select', { id });
      for (const o of d.options) sel.append(el('option', { value: o.value, text: o.label, selected: this.store.str(d.key) === o.value }));
      sel.addEventListener('change', () => this.store.set(d.key, sel.value));
      row.append(lab, sel);
    }
    if (hint) row.append(hint);
    return row;
  }

  private fmt(d: Def & { kind: 'range' }, v: number): string {
    const dec = d.step < 0.01 ? 3 : d.step < 0.1 ? 2 : d.step < 1 ? 2 : 0;
    return `${Number(v.toFixed(dec))}${d.unit ? ` ${d.unit}` : ''}`;
  }
}
