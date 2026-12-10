// لوحة العمل: عملية وواضحة وسريعة (مش بشكل الدماغ). بتنفتح من الخريطة.
// الإجراءات هون أزرار موقوفة بنص توضيحي؛ بتتفعّل بمرحلة لاحقة.
import type { Item, Product, Region, VideoPath, World } from '../data/model';
import { T, nf } from '../i18n/ar';
import { clear, el } from './dom';

export interface PanelCtx {
  world: World;
  libName: (lib: string) => string;
  libColor: (lib: string) => string;
  productColor: (id: string) => string;
  /** نادِ لما المستخدم يختار صف يدخل فيه */
  enter: (index: number) => void;
  selectPath: (index: number) => void;
  selectedPath: () => number;
}

export interface PanelState {
  level: number;
  path: [number | null, number | null, number | null];
  selectedPath: number;
}

const STATE_ORDER = ['win', 'test', 'new', 'planned', 'tired', 'refused', 'ok'];

export class Panel {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private title: HTMLElement;
  private crumb: HTMLElement;
  private grip: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;
  private ctx: PanelCtx;
  private filter = { q: '', state: '' };
  private last = '';
  expanded = false;
  onClose: () => void = () => {};
  onExpand: (expanded: boolean) => void = () => {};

  constructor(ctx: PanelCtx) {
    this.ctx = ctx;
    this.grip = el('button', { class: 'grip', type: 'button', 'aria-label': T.panelToggle }, el('i'));
    this.grip.addEventListener('click', () => this.setExpanded(!this.expanded));
    this.closeBtn = el('button', { class: 'x', type: 'button', 'aria-label': T.close, text: '✕' });
    this.closeBtn.addEventListener('click', () => this.onClose());
    this.title = el('div', { class: 'p-title' });
    this.crumb = el('div', { class: 'p-kind' });
    const head = el('header', { class: 'p-head' }, el('div', { class: 'p-ht' }, this.crumb, this.title), this.closeBtn);
    this.body = el('div', { class: 'p-body' });
    this.root = el('aside', { class: 'panel', 'aria-label': T.panelLabel, 'aria-hidden': 'true', inert: true }, this.grip, head, this.body);
  }

  setExpanded(v: boolean): void {
    this.expanded = v;
    this.root.classList.toggle('expanded', v);
    this.onExpand(v);
  }

  get open(): boolean {
    return this.root.classList.contains('open');
  }

  show(): void {
    this.root.classList.add('open');
    this.root.removeAttribute('inert');
    this.root.setAttribute('aria-hidden', 'false');
  }
  hide(): void {
    this.root.classList.remove('open');
    this.root.setAttribute('inert', '');
    this.root.setAttribute('aria-hidden', 'true');
    this.setExpanded(false);
  }

  /** ارسم حسب الحالة. بيتجاهل لو ما تغيّر شي. */
  render(st: PanelState, force = false): void {
    const key = `${st.level}|${st.path.join(',')}|${st.selectedPath}`;
    if (!force && key === this.last) return;
    const prevLevel = this.last.split('|')[0];
    this.last = key;
    if (prevLevel !== String(st.level)) this.filter = { q: '', state: '' };
    clear(this.body);
    this.body.scrollTop = 0;
    const w = this.ctx.world;
    const p = st.path[0] !== null ? w.products[st.path[0]] : null;
    const r = p && st.path[1] !== null ? p.regions[st.path[1]] : null;
    const it = r && st.path[2] !== null ? r.items[st.path[2]] : null;
    if (st.level === 0 || !p) return this.universe();
    if (st.level === 1 && st.selectedPath >= 0 && p.paths[st.selectedPath]) return this.pathView(p, p.paths[st.selectedPath]);
    if (st.level === 1) return this.productView(p);
    if (st.level === 2 && r) return this.libraryView(p, r);
    if (it && r) return this.itemView(p, r, it, st.path[2] as number);
    return this.universe();
  }

  // ───────── الكون: قائمة المنتجات
  private universe(): void {
    this.crumb.textContent = T.universe;
    this.title.textContent = T.allProducts;
    const w = this.ctx.world;
    const list = el('ul', { class: 'rows' });
    w.products.forEach((p, i) => {
      const c = this.ctx.productColor(p.id);
      const win = p.paths.filter((x) => x.win).length;
      const row = el('li', {}, this.rowBtn(c, p.isGeneral ? `${p.name} (${T.sharedNote})` : p.name, `${T.librariesCount(p.regions.length)} · ${T.itemsCount(p.count)}${win ? ` · ${T.pathWinCount(win)}` : ''}`, () => this.ctx.enter(i)));
      list.append(row);
    });
    this.body.append(this.hint(T.pickProduct), list, this.actions('product', true));
  }

  // ───────── منتج
  private productView(p: Product): void {
    this.crumb.textContent = p.isGeneral ? T.clusterGeneral : T.clusterProduct;
    this.title.textContent = p.name;
    this.title.style.setProperty('--c', this.ctx.productColor(p.id));
    const wins = p.paths.filter((x) => x.win).length;
    this.body.append(this.stats([[nf(p.regions.length), T.library], [nf(p.count), T.item], [nf(p.paths.length), T.statPaths], [nf(wins), T.pathWin]]));
    this.body.append(this.section(T.librariesTitle));
    const list = el('ul', { class: 'rows' });
    p.regions.forEach((r, i) => {
      list.append(el('li', {}, this.rowBtn(this.ctx.libColor(r.lib), r.name, T.itemsCount(r.items.length), () => this.ctx.enter(i), 'star')));
    });
    this.body.append(list);
    if (p.paths.length) {
      this.body.append(this.section(T.pathsTitle));
      const pl = el('ul', { class: 'rows paths' });
      p.paths.forEach((pa, i) => pl.append(el('li', {}, this.pathRow(p, pa, i))));
      this.body.append(pl);
    }
    this.body.append(this.actions('product'));
  }

  private pathRow(p: Product, pa: VideoPath, i: number): HTMLElement {
    const b = el('button', { class: `row path${pa.win ? ' win' : ''}`, type: 'button' });
    const chips = el('span', { class: 'chain' });
    pa.steps.forEach((s, k) => {
      const reg = p.regions[s.region];
      if (k) chips.append(el('i', { class: 'arr', text: '›' }));
      chips.append(el('span', { class: 'chip', style: `--c:${this.ctx.libColor(reg.lib)}`, text: T.steps[reg.lib] ?? reg.name }));
    });
    b.append(el('span', { class: 'r-main' }, el('b', { text: pa.name }), el('small', { text: `${pa.win ? T.pathWin : T.pathTest} · ${T.pathVideos(pa.videos)}` })), chips);
    b.addEventListener('click', () => this.ctx.selectPath(i));
    return b;
  }

  // ───────── مسار فيديو
  private pathView(p: Product, pa: VideoPath): void {
    this.crumb.textContent = `${p.name} · ${pa.win ? T.pathWinFull : T.pathTrialFull}`;
    this.title.textContent = pa.name;
    this.title.style.setProperty('--c', pa.win ? 'var(--gold)' : 'var(--cyan)');
    this.body.append(this.stats([[nf(pa.steps.length), T.statSteps], [nf(pa.videos), T.statVideos], [pa.win ? T.pathWin : T.statTrial, T.statState]]));
    this.body.append(this.section(T.pathSteps));
    const list = el('ol', { class: 'steps' });
    pa.steps.forEach((s, k) => {
      const reg = p.regions[s.region];
      const item = reg.items[s.item];
      list.append(
        el('li', { style: `--c:${this.ctx.libColor(reg.lib)}` }, el('span', { class: 'n', text: nf(k + 1) }), el('span', { class: 'r-main' }, el('b', { text: item.name }), el('small', { text: `${T.steps[reg.lib] ?? reg.name} · ${reg.name}` })), this.stateBadge(item.state)),
      );
    });
    this.body.append(list);
    const back = el('button', { class: 'ghost', type: 'button', text: T.backToPaths });
    back.addEventListener('click', () => this.ctx.selectPath(-1));
    this.body.append(back, this.actions('path'));
  }

  // ───────── مكتبة
  private libraryView(p: Product, r: Region): void {
    this.crumb.textContent = `${p.name} › ${T.library}`;
    this.title.textContent = r.name;
    this.title.style.setProperty('--c', this.ctx.libColor(r.lib));
    const counts: Record<string, number> = {};
    for (const it of r.items) counts[it.state] = (counts[it.state] ?? 0) + 1;
    this.body.append(this.stats([[nf(r.items.length), T.item], [nf(counts.win ?? 0), T.states.win], [nf(counts.test ?? 0), T.states.test], [nf(counts.refused ?? 0), T.refusedShort]]));

    const search = el('input', { class: 'search', type: 'search', placeholder: T.search, 'aria-label': T.search, value: this.filter.q });
    const chips = el('div', { class: 'fchips', role: 'group', 'aria-label': T.filterByState });
    const states = ['', ...STATE_ORDER.filter((s) => counts[s])];
    const list = el('ul', { class: 'rows items' });
    const draw = () => {
      clear(list);
      const q = this.filter.q.trim();
      let n = 0;
      r.items.forEach((it, i) => {
        if (this.filter.state && it.state !== this.filter.state) return;
        if (q && !it.name.includes(q)) return;
        n++;
        const meta = `${T.states[it.state] ?? it.state} · ${T.usedTimes(it.uses)}`;
        list.append(el('li', {}, this.rowBtn(this.ctx.libColor(r.lib), it.name, meta, () => this.ctx.enter(i), `dot s-${it.state}`)));
      });
      if (!n) list.append(el('li', { class: 'empty', text: T.noResults }));
    };
    const drawChips = () => {
      clear(chips);
      for (const s of states) {
        const b = el('button', { class: `fc${this.filter.state === s ? ' on' : ''}`, type: 'button', text: s ? T.states[s] : T.all });
        b.addEventListener('click', () => {
          this.filter.state = s;
          drawChips();
          draw();
        });
        chips.append(b);
      }
    };
    search.addEventListener('input', () => {
      this.filter.q = search.value;
      draw();
    });
    drawChips();
    draw();
    this.body.append(search, chips, list, this.actions('library'));
  }

  // ───────── قطعة
  private itemView(p: Product, r: Region, it: Item, idx: number): void {
    this.crumb.textContent = `${p.name} › ${r.name}`;
    this.title.textContent = it.name;
    this.title.style.setProperty('--c', this.ctx.libColor(r.lib));
    this.body.append(this.stateBadge(it.state, true));
    this.body.append(
      this.kv([
        [T.rank, `#${nf(it.rank + 1)}`],
        [T.usesLabel, nf(it.uses)],
        [T.source, it.source],
        [T.addedBy, it.addedBy],
      ]),
    );
    const inPaths = p.paths.filter((pa) => pa.steps.some((s) => s.region === r.index && s.item === idx));
    if (inPaths.length) {
      this.body.append(this.section(T.inPaths));
      const l = el('ul', { class: 'rows' });
      inPaths.forEach((pa) => l.append(el('li', {}, el('div', { class: `row static${pa.win ? ' win' : ''}` }, el('span', { class: 'r-main' }, el('b', { text: pa.name }), el('small', { text: pa.win ? T.pathWin : T.pathTest }))))));
      this.body.append(l);
    }
    this.body.append(this.section(T.tiesTitle));
    if (it.ties.length) {
      const l = el('ul', { class: 'rows' });
      it.ties.slice(0, 6).forEach((t) => {
        const o = r.items[t];
        if (o) l.append(el('li', {}, el('div', { class: 'row static' }, el('span', { class: 'r-main' }, el('b', { text: o.name }), el('small', { text: T.states[o.state] ?? o.state })))));
      });
      this.body.append(l);
    } else this.body.append(this.hint(T.noTies));
    if (it.usedBy.length) {
      this.body.append(this.section(T.usedByTitle));
      const l = el('ul', { class: 'rows' });
      it.usedBy.forEach((pi) => {
        const pr = this.ctx.world.products[pi];
        if (pr) l.append(el('li', {}, el('div', { class: 'row static' }, el('span', { class: 'sw-dot', style: `--c:${this.ctx.productColor(pr.id)}` }), el('span', { class: 'r-main' }, el('b', { text: pr.name })))));
      });
      this.body.append(l);
    }
    this.body.append(this.actions('item'));
  }

  // ───────── أدوات رسم
  private rowBtn(color: string, main: string, sub: string, on: () => void, mark = 'dot'): HTMLElement {
    const b = el('button', { class: 'row', type: 'button' }, el('span', { class: `mk ${mark}`, style: `--c:${color}` }), el('span', { class: 'r-main' }, el('b', { text: main }), el('small', { text: sub })), el('i', { class: 'go', 'aria-hidden': 'true', text: '‹' }));
    b.addEventListener('click', on);
    return b;
  }
  private stats(rows: [string, string][]): HTMLElement {
    return el('div', { class: 'stats' }, ...rows.map(([n, l]) => el('div', {}, el('b', { text: n }), el('small', { text: l }))));
  }
  private kv(rows: [string, string][]): HTMLElement {
    return el('dl', { class: 'kv' }, ...rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));
  }
  private section(t: string): HTMLElement {
    return el('h3', { class: 'sec', text: t });
  }
  private hint(t: string): HTMLElement {
    return el('p', { class: 'hint', text: t });
  }
  private stateBadge(state: string, big = false): HTMLElement {
    return el('span', { class: `badge s-${state}${big ? ' big' : ''}`, text: T.states[state] ?? state });
  }
  private actions(kind: 'product' | 'library' | 'item' | 'path', compact = false): HTMLElement {
    const wrap = el('section', { class: 'actions', 'aria-label': T.actionsTitle });
    wrap.append(el('h3', { class: 'sec', text: T.actionsTitle }));
    const list = compact ? T.actions.product.slice(0, 2) : T.actions[kind];
    const g = el('div', { class: 'abtns' });
    for (const a of list) g.append(el('button', { class: 'act', type: 'button', disabled: true, 'aria-disabled': 'true', title: T.actionsSoon }, el('span', { text: a }), el('em', { text: T.soon })));
    wrap.append(g, el('p', { class: 'hint small', text: T.actionsSoon }));
    return wrap;
  }
}
