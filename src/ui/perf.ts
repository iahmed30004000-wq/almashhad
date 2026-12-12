// فحص الأداء على الجهاز (?perf=1): يمشي المستويات الأربعة دخولاً وخروجاً ويقيس زمن كل إطار حقيقي.
// النتيجة جدول بالعربي + JSON قابل للنسخ. ما في أي شي بينبعت لحاله؛ كله على الشاشة.
// الذاكرة كلها بتتحجز عند البدء (مش لكل إطار).
import type { Engine } from '../scene/engine';
import type { SettingsStore } from '../settings/store';
import { T, nf } from '../i18n/ar';
import { el } from './dom';

type Step = { kind: 'rest' | 'enter' | 'exit'; level: number };

/** الجولة: وقوف بكل مستوى، ودخول لكل مستوى أعمق، وخروج للرجوع. */
const PLAN: Step[] = [
  { kind: 'rest', level: 0 },
  { kind: 'enter', level: 1 },
  { kind: 'rest', level: 1 },
  { kind: 'enter', level: 2 },
  { kind: 'rest', level: 2 },
  { kind: 'enter', level: 3 },
  { kind: 'rest', level: 3 },
  { kind: 'exit', level: 2 },
  { kind: 'exit', level: 1 },
  { kind: 'exit', level: 0 },
];
const MAX_FRAMES = 4096;
const SKIP = 6; // إطارات أولية بكل مقطع وقوف (التقاط الأنفاس بعد التبديل)
const MIN_FRAMES = 10; // أقل عدد إطارات مقيسة لمقطع وقوف
const MOVE_TIMEOUT = 90; // ثواني حقيقية؛ على جهاز بطيء جداً الانتقال بياخد أطول (الحركة مربوطة بالإطارات)

interface Seg {
  step: Step;
  ms: Float32Array;
  n: number;
  skipped: number;
  secs: number;
  tier: string;
  pr0: number; // عدد برامج الشيدر عند بداية المقطع
  t0: number; // وقت بداية المقطع/نهايته (performance.now) لربطه بقياسات خارجية (مثل زمن ترجمة الشيدر)
  t1: number;
  pr1: number; // وعند نهايته: الفرق = كم برنامج انترجم أثناء المقطع (ترجمة شيدر = توقف)
}

export interface PerfRow {
  label: string;
  frames: number;
  fps: number;
  p95: number;
  worst: number;
  ok: boolean;
}

export class PerfCheck {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private startBtn: HTMLButtonElement;
  private copyBtn: HTMLButtonElement;
  private out: HTMLTextAreaElement;
  private status: HTMLElement;
  private segs: Seg[] = [];
  private idx = -1;
  private running = false;
  private begun = false;
  private pending = false;
  private pendingFor = 0;
  private engine: Engine;
  private settings: SettingsStore;
  private scratch = new Float32Array(MAX_FRAMES);

  constructor(engine: Engine, settings: SettingsStore) {
    this.engine = engine;
    this.settings = settings;
    this.startBtn = el('button', { class: 'perf-go', type: 'button', text: T.perf.start });
    this.startBtn.addEventListener('click', () => this.start());
    this.copyBtn = el('button', { class: 'perf-copy', type: 'button', text: T.perf.copy, hidden: true });
    this.copyBtn.addEventListener('click', () => void this.copy());
    const close = el('button', { class: 'x perf-x', type: 'button', 'aria-label': T.perf.close, text: T.perf.closeMark });
    close.addEventListener('click', () => this.root.remove());
    this.status = el('p', { class: 'perf-status', role: 'status', 'aria-live': 'polite' });
    this.body = el('div', { class: 'perf-body' });
    this.out = el('textarea', { class: 'perf-json', readonly: true, rows: 4, 'aria-label': T.perf.jsonLabel, hidden: true });
    this.root = el(
      'section',
      { class: 'perf', 'aria-label': T.perf.title },
      el('header', {}, el('b', { text: T.perf.title }), close),
      el('p', { class: 'hint', text: T.perf.intro }),
      el('div', { class: 'perf-act' }, this.startBtn, this.copyBtn),
      this.status,
      this.body,
      this.out,
    );
  }

  get active(): boolean {
    return this.running;
  }

  private start(): void {
    if (this.running) return;
    this.segs = PLAN.map((step) => ({ step, ms: new Float32Array(MAX_FRAMES), n: 0, skipped: 0, secs: 0, tier: '', pr0: 0, pr1: 0, t0: 0, t1: 0 }));
    this.idx = -1;
    this.running = true;
    this.begun = false;
    this.startBtn.disabled = true;
    this.startBtn.textContent = T.perf.running;
    this.copyBtn.hidden = true;
    this.out.hidden = true;
    this.body.replaceChildren();
    this.status.textContent = '';
    // لازم نبدأ من الكون
    this.engine.selectPath(-1);
    if (this.engine.nav.level !== 0 || !this.engine.nav.settled) this.engine.nav.goTo(0, 0.6);
  }

  /** نادِها كل إطار من حلقة المحرك بالزمن الحقيقي. */
  frame(dt: number): void {
    if (!this.running || dt <= 0) return;
    dt = Math.min(dt, 10);
    const nav = this.engine.nav;
    if (!this.begun) {
      if (nav.settled && nav.level === 0) {
        this.begun = true;
        this.next();
      }
      return;
    }
    const seg = this.segs[this.idx];
    if (this.pending) {
      // الانتقال ما قبل يبدأ (مثلاً لسا بنص حركة): جرّب بكل إطار، وبعد 5 ثواني الفحص بيفشل بوضوح
      this.pendingFor += dt;
      if (this.startMove(seg.step.kind)) this.pending = false;
      else if (this.pendingFor > 5) return this.abort();
      return;
    }
    seg.secs += dt;
    // الانتقال نفسه هو المقيس: ما نتخطى منه شي. التخطي للوقوف بس (التقاط الأنفاس بعد التبديل).
    if (seg.step.kind === 'rest' && seg.skipped < SKIP) seg.skipped++;
    else if (seg.n < MAX_FRAMES) seg.ms[seg.n++] = dt * 1000;
    const dwell = this.settings.num('perf.dwellSeconds');
    if (seg.step.kind === 'rest') {
      // مدة الوقوف + حد أدنى من العينات (على جهاز بطيء جداً الثانية الوحدة ما بتعطي إطارات كفاية)
      if (seg.secs >= dwell && seg.n >= MIN_FRAMES) this.next();
      else if (seg.secs > MOVE_TIMEOUT) this.abort();
    } else if (seg.secs > MOVE_TIMEOUT) this.abort();
    else if (nav.settled && seg.secs > 0.2) this.next();
  }

  private programs(): number {
    return this.engine.renderer.info.programs?.length ?? 0;
  }

  private next(): void {
    if (this.idx >= 0) {
      this.segs[this.idx].tier = this.engine.stats.tier;
      this.segs[this.idx].pr1 = this.programs();
      this.segs[this.idx].t1 = performance.now();
    }
    this.idx++;
    if (this.idx >= this.segs.length) return this.finish();
    this.segs[this.idx].pr0 = this.programs();
    this.segs[this.idx].t0 = performance.now();
    const { kind } = this.segs[this.idx].step;
    this.status.textContent = `${this.idx + 1} / ${this.segs.length}`;
    // الانتقال يبدأ من أول إطار بالمقطع (ولو رفضه المحرك نعيد المحاولة)
    this.pending = kind !== 'rest';
    this.pendingFor = 0;
    if (this.pending && this.startMove(kind)) this.pending = false;
  }

  private startMove(kind: Step['kind']): boolean {
    const nav = this.engine.nav;
    return kind === 'enter' ? nav.enter(this.idx === 1 ? 1 : 0) : nav.exit();
  }

  private abort(): void {
    this.running = false;
    this.pending = false;
    this.status.textContent = T.perf.failed;
    this.status.classList.add('bad');
    this.startBtn.disabled = false;
    this.startBtn.textContent = T.perf.again;
  }

  private label(s: Step): string {
    const lv = T.levels[s.level];
    return s.kind === 'rest' ? `${T.perf.rest}: ${lv}` : s.kind === 'enter' ? `${T.perf.enter} ← ${lv}` : `${T.perf.exit} ← ${lv}`;
  }

  /** حساب صف من عينات (بدون تخصيص كبير: ننسخ لمصفوفة مشتركة ونرتّب). */
  static summarize(ms: Float32Array, n: number, scratch: Float32Array, p95Limit: number): Omit<PerfRow, 'label'> {
    if (n === 0) return { frames: 0, fps: 0, p95: 0, worst: 0, ok: false };
    const a = scratch.subarray(0, n);
    a.set(ms.subarray(0, n));
    a.sort();
    let sum = 0;
    for (let i = 0; i < n; i++) sum += a[i];
    const p95 = a[Math.min(n - 1, Math.floor(n * 0.95))];
    return { frames: n, fps: 1000 / (sum / n), p95, worst: a[n - 1], ok: p95 <= p95Limit };
  }

  private finish(): void {
    this.running = false;
    const limit = this.settings.num('perf.p95Ms');
    const rows: PerfRow[] = this.segs.map((s) => ({ label: this.label(s.step), ...PerfCheck.summarize(s.ms, s.n, this.scratch, limit) }));
    const bad = rows.filter((r) => !r.ok).length;
    this.status.textContent = bad ? T.perf.verdictBad(bad, limit) : T.perf.verdictOk(limit);
    this.status.classList.toggle('bad', bad > 0);
    const tbl = el('table', { class: 'perf-tbl' });
    tbl.append(el('thead', {}, el('tr', {}, ...T.perf.cols.map((c) => el('th', { text: c })))));
    const tb = el('tbody');
    for (const r of rows) {
      tb.append(el('tr', { class: r.ok ? '' : 'bad' }, el('td', { text: r.label }), el('td', { text: nf(r.frames) }), el('td', { text: r.fps.toFixed(0) }), el('td', { text: r.p95.toFixed(1) }), el('td', { text: r.worst.toFixed(1) }), el('td', { text: r.ok ? T.perf.ok : T.perf.slow })));
    }
    tbl.append(tb);
    this.body.replaceChildren(tbl, el('p', { class: 'hint small', text: T.perf.note }));
    const report = this.report(rows, limit);
    this.out.value = JSON.stringify(report);
    this.out.hidden = false;
    this.copyBtn.hidden = false;
    this.startBtn.disabled = false;
    this.startBtn.textContent = T.perf.again;
    (window as unknown as { __perfReport?: unknown }).__perfReport = report;
  }

  private report(rows: PerfRow[], limit: number): unknown {
    const g = this.engine.gpuInfo();
    return {
      when: new Date().toISOString(),
      device: { gpu: g.renderer, memoryGB: g.deviceMemory ?? null, cores: g.cores ?? null, screen: `${screen.width}x${screen.height}`, dpr: devicePixelRatio, ua: navigator.userAgent },
      quality: { mode: this.settings.str('quality.mode'), tier: this.engine.stats.tier, targetFps: this.settings.num('quality.targetFps') },
      limitMs: limit,
      dwellSeconds: this.settings.num('perf.dwellSeconds'),
      rows: rows.map((r, i) => ({ step: PLAN[i].kind, level: PLAN[i].level, tier: this.segs[i].tier, frames: r.frames, fps: Math.round(r.fps), p95Ms: +r.p95.toFixed(1), worstMs: +r.worst.toFixed(1), compiled: this.segs[i].pr1 - this.segs[i].pr0, t0: Math.round(this.segs[i].t0), t1: Math.round(this.segs[i].t1), ok: r.ok })),
    };
  }

  private async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.out.value);
    } catch {
      this.out.select();
      document.execCommand('copy');
    }
    this.copyBtn.textContent = T.perf.copied;
    setTimeout(() => (this.copyBtn.textContent = T.perf.copy), 1500);
  }
}
