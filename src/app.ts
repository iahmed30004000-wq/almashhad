// التركيب: المشهد ↔ الصوت ↔ الإعدادات ↔ الواجهة.
import { CATALOG } from './settings/catalog';
import { SettingsStore } from './settings/store';
import { buildWorld } from './data/model';
import { Engine } from './scene/engine';
import { AudioEngine, audioConfigFrom } from './audio/engine';
import { T } from './i18n/ar';
import { el } from './ui/dom';
import { buildSwitches } from './ui/switches';
import { Hud } from './ui/hud';
import { Panel } from './ui/panel';
import { SettingsPanel, type OwnAccount, type ServerSetting } from './ui/settingsPanel';
import { attachInput } from './ui/input';
import { PerfCheck } from './ui/perf';

type SoundApi = Pick<AudioEngine, 'enable' | 'disable' | 'setDepth' | 'transition' | 'pick' | 'tap' | 'spikeFire' | 'spikeProgress' | 'stopSpikeGlide' | 'node' | 'arrive' | 'switchSound' | 'welcome' | 'setConfig'>;

export interface AppOptions {
  capture?: boolean;
}

export class App {
  readonly settings: SettingsStore;
  readonly engine: Engine;
  readonly hud: Hud;
  readonly panel: Panel;
  readonly drawer: SettingsPanel;
  /** بالتصوير: سجل نداءات الصوت مع الزمن الافتراضي */
  readonly audioLog: { t: number; m: string; a: unknown[] }[] = [];
  private audio: SoundApi | null = null;
  private panelWanted = false;
  private hintUntil = 0;
  private capture: boolean;
  private refreshStrip: () => void;
  private lastDepthSent = -1;
  private root: HTMLElement;
  private lastPanelLevel = -1;

  constructor(root: HTMLElement, canvas: HTMLCanvasElement, opts: AppOptions = {}) {
    this.root = root;
    this.capture = !!opts.capture;
    this.settings = new SettingsStore(this.capture ? null : window.localStorage);
    if (!this.capture && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && !this.hasStored('motion.reduce')) this.settings.set('motion.reduce', true, false);
    const world = buildWorld();
    this.engine = new Engine(canvas, this.settings, world, { capture: this.capture });

    const sw = buildSwitches(
      {
        settings: this.settings,
        sound: (k, on, x) => this.switchSound(k, on, x),
        toast: (t) => this.hud.toast(t),
      },
      () => this.engine.tier,
    );
    this.refreshStrip = sw.refresh;
    this.hud = new Hud({ engine: this.engine, strip: sw.root, showList: () => this.toggleList(), showSettings: () => this.toggleSettings(), badge: this.settings.bool('look.demoBadge') });
    this.hud.mount(root);

    this.panel = new Panel({
      world,
      libName: (l) => CATALOG.libraries.find((x) => x.id === l)?.name ?? l,
      libColor: (l) => this.settings.str(`color.lib.${l}`),
      productColor: (id) => this.settings.str(id === 'general' ? 'color.product.general' : `color.product.${id}`),
      enter: (i) => {
        if (this.engine.nav.settled) {
          this.engine.nav.enter(i);
          this.sound((s) => s.pick(i));
        }
      },
      selectPath: (i) => this.engine.selectPath(i),
      selectedPath: () => this.engine.selectedPath,
    });
    this.panel.onClose = () => {
      this.panelWanted = false;
      this.syncPanel();
    };
    this.panel.onExpand = () => this.applyInsets();
    root.append(this.panel.root);

    this.drawer = new SettingsPanel({ store: this.settings, sound: (k, on, x) => this.switchSound(k, on, x) });
    this.drawer.onClose = () => this.toggleSettings(false);
    root.append(this.drawer.root);
    this.loadAccount();

    this.wireEngine();
    if (!this.capture && new URLSearchParams(location.search).get('perf') === '1') {
      this.perf = new PerfCheck(this.engine, this.settings);
      root.append(this.perf.root);
      this.engine.events.frame = (dt) => this.perf?.frame(dt);
    }
    this.settings.subscribe((key) => this.onSetting(key));
    if (!this.capture) {
      attachInput(root, this.engine, {
        onTap: (r) => this.afterTap(r),
        onInteract: () => this.interact(),
        onKey: (k) => this.onKey(k),
      });
      addEventListener('resize', () => {
        this.engine.resize();
        this.applyInsets(true);
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.audio?.disable();
        else if (this.settings.bool('sound.on')) {
          void this.audio?.enable().then(
            () => (this.settings.bool('sound.on') ? undefined : this.audio?.disable()),
            () => this.audioFailed(),
          );
        }
      });
    }
    this.applyInsets(true);
    this.hintUntil = this.engine.time + 9;
    this.hud.setHint(T.hintGesture, true);
  }

  /** نتيجة لمسة: صوت الاختيار أو النقرة. */
  afterTap(r: 'enter' | 'fire' | 'select' | 'none'): void {
    if (r === 'enter' || r === 'select') this.sound((s) => s.pick(this.engine.nav.path.filter((x) => x !== null).length));
    if (r === 'none') this.sound((s) => s.tap());
  }

  /** أول تفاعل بيخفي الإرشاد. */
  interact(): void {
    this.hintUntil = 0;
    this.hud.setHint('', false);
  }

  private hasStored(key: string): boolean {
    try {
      return !!window.localStorage.getItem('mashhad.settings.v1')?.includes(`"${key}"`);
    } catch {
      return false;
    }
  }

  // ───────── الصوت
  private sound(f: (s: SoundApi) => void): void {
    if (this.audio && this.settings.bool('sound.on')) f(this.audio);
  }

  private switchSound(kind: string, on: boolean, extra = 0): void {
    if (kind === 'sound') return;
    this.sound((s) => s.switchSound(kind, on, extra));
  }

  private makeAudio(): SoundApi {
    if (this.capture) {
      const log = this.audioLog;
      const clock = () => this.engine.time;
      return new Proxy({} as SoundApi, {
        get: (_t, m: string) => (...a: unknown[]) => {
          log.push({ t: clock(), m, a });
          return m === 'enable' ? Promise.resolve() : undefined;
        },
      });
    }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    return new AudioEngine(ctx, audioConfigFrom((k) => (typeof this.settings.snapshot()[k] === 'number' ? this.settings.num(k) : this.settings.str(k))));
  }

  private audioCfg() {
    return audioConfigFrom((k) => (k === 'sound.scale' ? this.settings.str(k) : this.settings.num(k)));
  }

  private audioFailed(): void {
    this.settings.set('sound.on', false, false);
    this.hud.toast(T.audioFailed);
  }

  private onSetting(key: string): void {
    this.refreshStrip();
    if (key === 'sound.on') {
      if (this.settings.bool('sound.on')) {
        try {
          this.audio ??= this.makeAudio();
          this.audio.setConfig(this.audioCfg());
          void this.audio.enable().then(
            () => {
              if (!this.settings.bool('sound.on')) return this.audio?.disable();
              this.audio?.setDepth(this.engine.nav.D);
              this.audio?.welcome();
            },
            () => this.audioFailed(),
          );
          this.hud.setHint('', false);
        } catch {
          this.audioFailed();
        }
      } else this.audio?.disable();
    } else if (key.startsWith('sound.') && this.audio) this.audio.setConfig(this.audioCfg());
    if (key === 'look.demoBadge') this.hud.badge.hidden = !this.settings.bool(key);
  }

  // ───────── ربط المشهد
  /** لو الخادم فيه دخول: بنعرف الإيميل لزر الخروج. من file:// أو بدون دخول ما بنعمل شي (بدون أخطاء بالكونسول). */
  private loadAccount(): void {
    if (this.capture || !/^https?:$/.test(location.protocol)) return;
    const get = (url: string) => fetch(url, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null));
    // بالتسلسل: /api/settings بنطلبه بس لما الخادم يقول إن في حساب (بوضع التجربة المفتوح ما في هالمسار، ولا نبغى 404 بالكونسول)
    get('/api/me')
      .then(async (me: { email?: string } | null) => {
        if (!me || typeof me.email !== 'string') return;
        this.drawer.setAccount(me.email);
        const loadOwn = async (): Promise<OwnAccount[] | null> => {
          const a: { accounts?: (OwnAccount & { isOwn?: boolean })[] } | null = await get('/api/accounts?own=1').catch(() => null);
          return a?.accounts ? a.accounts.filter((x) => x.isOwn).map(({ platform, handle }) => ({ platform, handle })) : null;
        };
        this.drawer.enableConnect(true);
        const own = await loadOwn();
        if (own) {
          this.drawer.setOwnPages(own, {
            save: async (platform, handle, isOwn) => {
              try {
                const r = await fetch('/api/accounts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ platform, handle, isOwn }), credentials: 'same-origin' });
                return r.ok ? await loadOwn() : null;
              } catch {
                return null;
              }
            },
          });
        }
        const st: { settings?: ServerSetting[] } | null = await get('/api/settings');
        if (!st?.settings) return;
        this.drawer.setServer(st.settings, async (key, value) => {
          try {
            const r = await fetch(`/api/settings/${key}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value }), credentials: 'same-origin' });
            return r.ok;
          } catch {
            return false;
          }
        });
      })
      .catch(() => {});
  }

  private wireEngine(): void {
    const e = this.engine;
    e.events.transition = (a, b, s) => {
      this.sound((x) => x.transition(a, b, s));
      this.panel.hide();
      this.root.classList.remove('panel-open');
      this.applyInsets();
      this.hud.setListActive(false);
    };
    e.events.settle = (level) => {
      this.panelWanted = level >= 1;
      this.syncPanel();
      this.titleCardFor(level);
      if (level === 0 || level === 3) {
        this.hintUntil = e.time + 8;
        this.hud.setHint(level === 3 ? T.hintTapNeuron : T.hintGesture, true);
      } else this.hud.setHint('', false);
    };
    e.events.select = (sel) => {
      if (sel) {
        this.sound((x) => x.pick(sel.index + 3));
        this.panelWanted = true;
      }
      this.syncPanel(true);
    };
    e.events.quality = (tier, reason) => {
      this.refreshStrip();
      if (this.settings.str('quality.mode') === 'auto' && reason === 'down') this.hud.toast(T.qualityStepped(T.quality[tier] ?? tier));
    };
    e.events.spike = {
      fire: () => this.sound((x) => x.spikeFire()),
      node: (i, n) => this.sound((x) => x.node(i, n)),
      arrive: (i) => this.sound((x) => x.arrive(i)),
    };
  }

  private titleCardFor(level: number): void {
    const n = this.engine.names();
    if (level === 1 && n.product) this.hud.titleCard(1, n.product, T.cluster, n.productColor);
    else if (level === 2 && n.library) this.hud.titleCard(2, n.library, n.product ?? '', n.libraryColor);
    else if (level === 3 && n.item) this.hud.titleCard(3, n.item.name, `${n.library ?? ''} · ${n.product ?? ''}`, n.libraryColor);
  }

  // ───────── اللوحات
  private state() {
    const n = this.engine.nav;
    return { level: n.settled ? n.level : Math.round(n.D), path: [...n.path] as [number | null, number | null, number | null], selectedPath: this.engine.selectedPath };
  }

  private syncPanel(force = false): void {
    if (this.panelWanted && this.engine.nav.settled) {
      this.panel.render(this.state(), force);
      this.panel.show();
    } else this.panel.hide();
    this.hud.setListActive(this.panel.open);
    this.root.classList.toggle('panel-open', this.panel.open);
    this.applyInsets();
  }

  private toggleList(): void {
    if (!this.engine.nav.settled) return;
    this.panelWanted = !this.panel.open;
    this.syncPanel(true);
    this.sound((s) => s.tap());
  }

  private toggleSettings(force?: boolean): void {
    const on = force ?? !this.drawer.open;
    if (on) this.drawer.show();
    else this.drawer.hide();
    this.root.classList.toggle('drawer-open', on);
    this.sound((s) => s.tap());
  }

  /** هوامش الكاميرا: اللوحة ما تغطي المشهد */
  private applyInsets(instant = false): void {
    const w = innerWidth;
    const h = innerHeight;
    const wide = w >= 760 && w / h > 0.95;
    let bottom = 0;
    let side = 0;
    if (this.panel.open) {
      if (wide) side = Math.min(400, Math.round(w * 0.34));
      else bottom = Math.round(h * (this.panel.expanded ? 0.5 : 0.42));
    }
    const top = Math.round(this.hud.top.getBoundingClientRect().bottom) + 6;
    this.engine.setInsets(bottom, side, top, instant);
    this.root.style.setProperty('--inset-b', `${bottom}px`);
    this.root.style.setProperty('--top-h', `${top}px`);
  }

  private onKey(k: string): boolean {
    const e = this.engine;
    switch (k) {
      case '+':
      case '=':
        this.hudZoom(1);
        return true;
      case '-':
      case '_':
        this.hudZoom(-1);
        return true;
      case 'Escape':
      case 'Backspace':
        if (this.drawer.open) this.toggleSettings(false);
        else if (e.selectedPath >= 0) e.selectPath(-1);
        else e.goUp();
        return true;
      case 'ArrowLeft':
        e.dragStart();
        e.dragMove(-18, 0, 0.016);
        e.dragEnd();
        return true;
      case 'ArrowRight':
        e.dragStart();
        e.dragMove(18, 0, 0.016);
        e.dragEnd();
        return true;
      case 'ArrowUp':
        e.dragStart();
        e.dragMove(0, -14, 0.016);
        e.dragEnd();
        return true;
      case 'ArrowDown':
        e.dragStart();
        e.dragMove(0, 14, 0.016);
        e.dragEnd();
        return true;
      case 'm':
      case 'M':
        this.settings.set('sound.on', !this.settings.bool('sound.on'));
        return true;
      case 's':
      case 'S':
        this.toggleSettings();
        return true;
      default:
        return false;
    }
  }

  private hudZoom(dir: number): void {
    const z = this.hud.zoom.querySelector<HTMLButtonElement>(dir > 0 ? '.zb.in' : '.zb.out');
    z?.click();
  }

  // ───────── الإطار
  /** بعد كل engine.step: حدّث الواجهة والصوت. */
  private perf: PerfCheck | null = null;
  private wasSpiking = false;

  tick(): void {
    const e = this.engine;
    this.hud.frame(e.labels());
    if (this.audio && this.settings.bool('sound.on')) {
      const D = e.nav.D;
      if (Math.abs(D - this.lastDepthSent) > 0.01) {
        this.audio.setDepth(D);
        this.lastDepthSent = D;
      }
      const spiking = e.neuron.spike.active;
      if (spiking) this.audio.spikeProgress(e.neuron.spike.progress);
      else if (this.wasSpiking) this.audio.stopSpikeGlide();
      this.wasSpiking = spiking;
    }
    if (this.hintUntil && e.time > this.hintUntil) {
      this.hintUntil = 0;
      this.hud.setHint('', false);
    }
    if (this.panel.open) this.panel.render(this.state());
    if (this.lastPanelLevel !== e.nav.level) this.lastPanelLevel = e.nav.level;
  }

  /** للتصوير الآلي: خطوة زمن واحدة. */
  step(dt: number): void {
    this.engine.step(dt);
    this.tick();
  }

  start(): void {
    const e = this.engine;
    const loop = () => {
      requestAnimationFrame(loop);
      if (!document.hidden) this.tick();
    };
    e.warmUp(); // ترجمة كل البرامج والشاشة لسا سودا قبل المقدمة
    e.start();
    requestAnimationFrame(loop);
  }
}

export function showFallback(root: HTMLElement, products: { name: string; count: number }[]): void {
  root.replaceChildren(
    el('main', { class: 'fallback' }, el('h1', { text: T.appName }), el('p', { text: T.noWebgl }), el('ul', {}, ...products.map((p) => el('li', { text: `${p.name} · ${T.itemsCount(p.count)}` })))),
  );
}
