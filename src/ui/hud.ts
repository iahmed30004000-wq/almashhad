// الواجهة العائمة فوق المشهد: مسار (منتج ← مكتبة ← قطعة) ظاهر دايماً، الأسماء، التقريب، الإرشاد.
import type { Engine, LabelOut } from '../scene/engine';
import { T } from '../i18n/ar';
import { clear, el } from './dom';

export interface HudParts {
  engine: Engine;
  strip: HTMLElement;
  showList: () => void;
  showSettings: () => void;
  badge: boolean;
}

export class Hud {
  readonly top: HTMLElement;
  readonly zoom: HTMLElement;
  readonly labelsEl: HTMLElement;
  readonly hint: HTMLElement;
  readonly toastEl: HTMLElement;
  readonly card: HTMLElement;
  readonly badge: HTMLElement;
  private crumb: HTMLElement;
  private crumbKey = '';
  private pool = new Map<string, HTMLElement>();
  private toastTimer = 0;
  private cardTimer = 0;
  private dots: HTMLElement[] = [];
  private engine: Engine;
  private listBtn: HTMLButtonElement;

  constructor(p: HudParts) {
    this.engine = p.engine;
    this.crumb = el('nav', { class: 'crumb', 'aria-label': 'المسار' });
    const gear = el('button', { class: 'ib gear', type: 'button', 'aria-label': T.settings }, el('i'));
    gear.addEventListener('click', p.showSettings);
    this.listBtn = el('button', { class: 'ib list', type: 'button', 'aria-label': T.list }, el('i'));
    this.listBtn.addEventListener('click', p.showList);
    this.badge = el('div', { class: 'badge-demo', text: T.demoBadge });
    this.badge.hidden = !p.badge;
    this.top = el('header', { class: 'top' }, el('div', { class: 'row1' }, el('div', { class: 'brand', 'aria-label': T.appName }, el('span', { class: 'logo', 'aria-hidden': 'true' }), el('b', { text: T.appName })), this.crumb, el('div', { class: 'tools' }, this.listBtn, gear)), this.badge, p.strip);

    const mk = (cls: string, label: string, on: () => void) => {
      const b = el('button', { class: `zb ${cls}`, type: 'button', 'aria-label': label }, el('i'));
      b.addEventListener('click', on);
      return b;
    };
    const dotsEl = el('div', { class: 'dots', 'aria-hidden': 'true' });
    for (let i = 0; i < 4; i++) {
      const d = el('i', { title: T.levels[i] });
      this.dots.push(d);
      dotsEl.append(d);
    }
    this.zoom = el('div', { class: 'zoom' }, mk('in', T.zoomIn, () => this.zoomStep(1)), dotsEl, mk('out', T.zoomOut, () => this.zoomStep(-1)));
    this.labelsEl = el('div', { class: 'labels', 'aria-hidden': 'true' });
    this.hint = el('div', { class: 'hint-bar', role: 'status', text: T.hintGesture });
    this.toastEl = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
    this.card = el('div', { class: 'tcard', 'aria-hidden': 'true' });
  }

  mount(parent: HTMLElement): void {
    parent.append(this.labelsEl, this.card, this.top, this.zoom, this.hint, this.toastEl);
  }

  private zoomStep(dir: number): void {
    const e = this.engine;
    if (!e.nav.settled) return;
    if (dir < 0) e.goUp();
    else if (e.nav.level === 0) e.nav.enter(this.defaultChild(0));
    else if (e.nav.level === 1) e.nav.enter(this.defaultChild(1));
    else if (e.nav.level === 2) e.nav.enter(this.defaultChild(2));
  }

  /** زر التقريب: أول عنصر مرئي قريب لمركز الشاشة. */
  private defaultChild(level: number): number {
    const r = this.engine.canvasRect();
    const hit = this.engine.pickAt(r.left + r.width / 2, r.top + r.height / 2 - this.engine.insetBottom() / 2, level);
    if (hit) return hit.index;
    return 0;
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), 1700);
  }

  titleCard(level: number, name: string, sub: string, color?: string): void {
    clear(this.card);
    this.card.style.setProperty('--c', color ?? '#fff');
    this.card.append(el('small', { text: sub }), el('b', { text: name }));
    this.card.classList.remove('on');
    void this.card.offsetWidth;
    this.card.classList.add('on');
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.card.classList.remove('on'), 2600);
    void level;
  }

  setHint(text: string, show: boolean): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.toggle('on', show);
  }

  setListActive(on: boolean): void {
    this.listBtn.classList.toggle('active', on);
  }

  /** كل إطار: مسار + أسماء + نقاط المستوى. */
  frame(labels: LabelOut[]): void {
    const e = this.engine;
    const b = e.breadcrumb();
    const key = [b.level, b.product, b.library, b.item].join('|');
    if (key !== this.crumbKey) {
      this.crumbKey = key;
      this.drawCrumb(b);
    }
    const D = e.nav.D;
    this.dots.forEach((d, i) => {
      d.style.setProperty('--k', String(Math.max(0, 1 - Math.abs(D - i))));
      d.classList.toggle('on', Math.abs(D - i) < 0.5);
    });
    this.drawLabels(labels);
  }

  private drawCrumb(b: ReturnType<Engine['breadcrumb']>): void {
    clear(this.crumb);
    this.crumb.classList.toggle('deep', !!b.library);
    const seg = (text: string, level: number, color: string | undefined, cls: string) => {
      const x = el('button', { class: `cr ${cls}`, type: 'button', style: color ? `--c:${color}` : null }, el('i', { class: 'cd' }), el('span', { text }));
      x.addEventListener('click', () => {
        if (this.engine.nav.level !== level || this.engine.nav.D % 1 !== 0) this.engine.goLevel(level);
      });
      return x;
    };
    const sep = () => el('i', { class: 'sep', 'aria-hidden': 'true', text: '‹' });
    this.crumb.append(seg(T.universe, 0, undefined, 'u'));
    if (b.product) this.crumb.append(sep(), seg(b.product, 1, b.productColor, 'p'));
    if (b.library) this.crumb.append(sep(), seg(b.library, 2, b.libraryColor, 'l'));
    if (b.item) this.crumb.append(sep(), seg(b.item, 3, b.libraryColor, 'i'));
    const last = this.crumb.lastElementChild;
    if (last) last.setAttribute('aria-current', 'page');
  }

  private drawLabels(labels: LabelOut[]): void {
    const seen = new Set<string>();
    for (const l of labels) {
      seen.add(l.key);
      let n = this.pool.get(l.key);
      if (!n) {
        n = el('div', { class: `lb k-${l.kind}${l.state ? ` s-${l.state}` : ''}` }, el('span', { class: 'lt', text: l.text }));
        const sub = l.kind === 'item' ? (l.state && l.state !== 'ok' ? T.states[l.state] : undefined) : l.sub;
        if (sub) n.append(el('small', { text: sub }));
        if (l.color) n.style.setProperty('--c', l.color);
        this.labelsEl.append(n);
        this.pool.set(l.key, n);
      }
      n.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px)`;
      n.style.opacity = l.a.toFixed(2);
    }
    for (const [k, n] of this.pool) {
      if (!seen.has(k)) {
        n.remove();
        this.pool.delete(k);
      }
    }
  }
}
