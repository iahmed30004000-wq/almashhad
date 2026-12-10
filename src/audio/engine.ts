// الصوت: كله يتولّد بالمتصفح (بلا ملفات). مغلق لحد ما أحمد يضغط مرة وحدة.
// كل الأرقام (المستوى، السلّم، أساس النغمة، الصدى) من الإعدادات.
import { scaleSteps } from './scales';

export interface AudioConfig {
  master: number;
  ambient: number;
  effects: number;
  nerve: number;
  scale: string;
  root: number;
  reverb: number;
}

type Ctx = BaseAudioContext;

export class AudioEngine {
  readonly ctx: Ctx;
  private cfg: AudioConfig;
  private master!: GainNode;
  private ambBus!: GainNode;
  private fxBus!: GainNode;
  private nerveBus!: GainNode;
  private wet!: GainNode;
  private dry!: GainNode;
  private noise!: AudioBuffer;
  private ambient: { drone: GainNode; lp: BiquadFilterNode; wind: GainNode; windBp: BiquadFilterNode; pad: GainNode; bio: GainNode; oscs: OscillatorNode[]; lfo: GainNode } | null = null;
  private clock: () => number;
  private started = false;
  private depth = 0;
  private spikeOsc: { osc: OscillatorNode; g: GainNode } | null = null;
  private lastPluck = -1;

  constructor(ctx: Ctx, cfg: AudioConfig, clock?: () => number) {
    this.ctx = ctx;
    this.cfg = cfg;
    this.clock = clock ?? (() => ctx.currentTime);
    this.build();
  }

  private now(): number {
    return this.clock();
  }

  setConfig(c: AudioConfig): void {
    this.cfg = c;
    const t = this.now();
    this.master.gain.setTargetAtTime(c.master * 0.9, t, 0.05);
    this.ambBus.gain.setTargetAtTime(c.ambient, t, 0.1);
    this.fxBus.gain.setTargetAtTime(c.effects, t, 0.05);
    this.nerveBus.gain.setTargetAtTime(c.nerve, t, 0.05);
    this.wet.gain.setTargetAtTime(c.reverb * 0.85, t, 0.1);
    this.dry.gain.setTargetAtTime(1 - c.reverb * 0.25, t, 0.1);
  }

  private build(): void {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 18;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    this.master.connect(comp).connect(ctx.destination);
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(3.2);
    this.dry.connect(this.master);
    this.wet.connect(conv).connect(this.master);
    const mk = (g: number) => {
      const n = ctx.createGain();
      n.gain.value = g;
      n.connect(this.dry);
      n.connect(this.wet);
      return n;
    };
    this.ambBus = mk(this.cfg.ambient);
    this.fxBus = mk(this.cfg.effects);
    this.nerveBus = mk(this.cfg.nerve);
    this.noise = this.noiseBuffer(2.4);
    this.setConfig(this.cfg);
    this.master.gain.value = 0;
  }

  private noiseBuffer(sec: number): AudioBuffer {
    const b = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * sec), this.ctx.sampleRate);
    const d = b.getChannelData(0);
    let s = 1234567;
    for (let i = 0; i < d.length; i++) {
      s = (s * 1664525 + 1013904223) >>> 0;
      d[i] = (s / 4294967296) * 2 - 1;
    }
    return b;
  }

  private impulse(sec: number): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * sec);
    const b = this.ctx.createBuffer(2, len, sr);
    let s = 987654321;
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) {
        s = (s * 1664525 + 1013904223) >>> 0;
        const n = (s / 4294967296) * 2 - 1;
        const t = i / len;
        d[i] = n * Math.pow(1 - t, 2.6) * (0.4 + 0.6 * Math.exp(-t * 6));
      }
    }
    return b;
  }

  // ───────── التشغيل والإيقاف
  /** لازم يتنادى بعد لمسة (سياسة المتصفح). */
  async enable(): Promise<void> {
    if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') await this.ctx.resume();
    const t = this.now();
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(this.cfg.master * 0.9, t, 0.4);
    if (!this.started) this.startAmbient();
    this.started = true;
  }

  disable(): void {
    this.stopSpikeGlide();
    const t = this.now();
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(0, t, 0.18);
    if (this.ctx instanceof AudioContext) {
      const c = this.ctx;
      setTimeout(() => {
        if (this.master.gain.value < 0.01) void c.suspend();
      }, 900);
    }
  }

  // ───────── الخلفية الحية
  private startAmbient(): void {
    const ctx = this.ctx;
    const t = this.now();
    const root = this.cfg.root;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 0.7;
    const drone = ctx.createGain();
    drone.gain.value = 0.0;
    drone.gain.setTargetAtTime(0.42, t, 2.2);
    const oscs: OscillatorNode[] = [];
    const mkOsc = (type: OscillatorType, f: number, det: number, g: number, dest: AudioNode) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const gg = ctx.createGain();
      gg.gain.value = g;
      o.connect(gg).connect(dest);
      o.start(t);
      oscs.push(o);
      return o;
    };
    mkOsc('sine', root / 2, 0, 0.55, lp);
    mkOsc('triangle', root / 2, 7, 0.3, lp);
    mkOsc('sine', (root / 2) * 1.5, -4, 0.28, lp);
    mkOsc('sine', root, 3, 0.16, lp);
    lp.connect(drone).connect(this.ambBus);
    // تنفّس بطيء
    const lfo = ctx.createGain();
    lfo.gain.value = 0.12;
    const lfoOsc = ctx.createOscillator();
    lfoOsc.frequency.value = 0.07;
    lfoOsc.connect(lfo).connect(drone.gain);
    lfoOsc.start(t);
    oscs.push(lfoOsc);
    // ريح الفضاء
    const wind = ctx.createGain();
    wind.gain.value = 0.0;
    wind.gain.setTargetAtTime(0.1, t, 3);
    const nz = ctx.createBufferSource();
    nz.buffer = this.noise;
    nz.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 2.2;
    const sweep = ctx.createGain();
    sweep.gain.value = 220;
    const sOsc = ctx.createOscillator();
    sOsc.frequency.value = 0.045;
    sOsc.connect(sweep).connect(bp.frequency);
    sOsc.start(t);
    oscs.push(sOsc);
    nz.connect(bp).connect(wind).connect(this.ambBus);
    nz.start(t);
    // لمعة علوية تنفتح مع العمق
    const pad = ctx.createGain();
    pad.gain.value = 0;
    const padLp = ctx.createBiquadFilter();
    padLp.type = 'lowpass';
    padLp.frequency.value = 2200;
    [4, 6, 9].forEach((deg, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = this.noteFreq(deg, 1);
      o.detune.value = (i - 1) * 6;
      const g = ctx.createGain();
      g.gain.value = 0.14;
      o.connect(g).connect(padLp);
      o.start(t);
      oscs.push(o);
    });
    padLp.connect(pad).connect(this.ambBus);
    // نبض حيوي خافت (يظهر عند العصبون)
    const bio = ctx.createGain();
    bio.gain.value = 0;
    const bioO = ctx.createOscillator();
    bioO.type = 'sine';
    bioO.frequency.value = root / 4;
    const bioAm = ctx.createGain();
    bioAm.gain.value = 0.5;
    const bioLfo = ctx.createOscillator();
    bioLfo.frequency.value = 1.1;
    bioLfo.connect(bioAm).connect(bio.gain);
    bioO.connect(bio).connect(this.ambBus);
    bioO.start(t);
    bioLfo.start(t);
    oscs.push(bioO, bioLfo);
    this.ambient = { drone, lp, wind, windBp: bp, pad, bio, oscs, lfo };
  }

  /** العمق الحالي (0..3): بيفتح الفلتر ويضيف الطبقات. */
  setDepth(D: number): void {
    this.depth = D;
    const a = this.ambient;
    if (!a) return;
    const t = this.now();
    a.lp.frequency.setTargetAtTime(300 + D * 260, t, 0.25);
    a.pad.gain.setTargetAtTime(Math.min(1, Math.max(0, D - 0.6)) * 0.3, t, 0.4);
    a.bio.gain.setTargetAtTime(Math.min(1, Math.max(0, D - 2.2)) * 0.22, t, 0.5);
    a.wind.gain.setTargetAtTime(0.1 * (1 - Math.min(1, D / 3) * 0.5), t, 0.5);
  }

  // ───────── أدوات التركيب
  /** تردد درجة من السلّم (deg ≥ 0) بأوكتاف إضافي. */
  noteFreq(deg: number, octave = 0): number {
    const steps = scaleSteps(this.cfg.scale);
    const n = steps.length;
    const oct = Math.floor(deg / n);
    const semis = steps[((deg % n) + n) % n] + 12 * (oct + octave);
    return this.cfg.root * Math.pow(2, semis / 12);
  }

  private env(g: GainNode, t: number, peak: number, a: number, d: number): void {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  private bell(f: number, t: number, dur: number, vol: number, bus: AudioNode = this.fxBus, bright = 1): void {
    const ctx = this.ctx;
    [1, 2.01, 3.5, 5.4].forEach((r, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * r;
      const g = ctx.createGain();
      this.env(g, t, (vol * (i === 0 ? 1 : 0.35 / i)) * (i === 0 ? 1 : bright), 0.006, dur / (1 + i * 0.7));
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  private whoosh(t: number, dur: number, f0: number, f1: number, vol: number, q = 3.2): void {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp).connect(g).connect(this.fxBus);
    s.start(t);
    s.stop(t + dur + 0.1);
  }

  private boom(t: number, f0: number, f1: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    const g = ctx.createGain();
    this.env(g, t, vol, 0.012, dur);
    o.connect(g).connect(this.fxBus);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  private riser(t: number, dur: number, deg: number, up: boolean, vol: number): void {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(up ? 400 : 3600, t);
    lp.frequency.exponentialRampToValueAtTime(up ? 3600 : 400, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * (up ? 0.85 : 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(this.fxBus);
    [0, 4].forEach((d, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const f = this.noteFreq(deg + d, 0);
      o.frequency.setValueAtTime(up ? f / 2 : f, t);
      o.frequency.exponentialRampToValueAtTime(up ? f : f / 2, t + dur);
      o.detune.value = i * 9 - 5;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  // ───────── الانتقالات السينمائية
  /** from/to مستويات. dur ثواني. */
  transition(from: number, to: number, dur: number): void {
    if (from === 3 && to < 3) this.stopSpikeGlide();
    const t = this.now();
    const down = to > from;
    const lvl = Math.max(from, to); // أعمق مستوى طرف بالانتقال
    const base = lvl * 2;
    this.whoosh(t, dur, down ? 180 : 3600 - lvl * 400, down ? 2600 + lvl * 700 : 160, 0.35 + lvl * 0.06, 2.6 + lvl);
    this.riser(t, dur * 0.95, base, down, 0.14);
    if (down) {
      this.boom(t + dur * 0.5, 100 + lvl * 20, 32, 1.4, 0.55);
      [0, 2, 4, 6].forEach((d, i) => this.bell(this.noteFreq(base + d, 1 + (lvl > 2 ? 1 : 0)), t + dur * 0.92 + i * 0.08, 2.6, 0.12 + lvl * 0.01));
      // تلألؤ
      for (let i = 0; i < 6; i++) this.bell(this.noteFreq(base + 4 + Math.floor((i * 7) % 5), 2), t + dur * (0.25 + i * 0.12), 1.1, 0.05, this.fxBus, 1.4);
      if (to === 3) {
        // مشبك: نقرة بلورية وخفقة
        this.boom(t + dur * 0.9, 150, 60, 0.5, 0.35);
        this.bell(this.noteFreq(9, 2), t + dur * 0.97, 2.4, 0.1, this.fxBus, 1.8);
      }
    } else {
      this.boom(t + dur * 0.78, 70 + lvl * 10, 28, 1.2, 0.4);
      [6, 4, 2, 0].forEach((d, i) => this.bell(this.noteFreq(base - 2 + d, 1), t + dur * (0.15 + i * 0.1), 1.8, 0.08));
      this.bell(this.noteFreq(Math.max(0, base - 2), 0), t + dur * 0.97, 3, 0.12);
    }
  }

  /** لمسة اختيار */
  pick(index: number): void {
    const t = this.now();
    this.bell(this.noteFreq(2 + (index % 7), 1), t, 1.4, 0.16);
    this.boom(t, 170, 85, 0.22, 0.14);
  }

  /** نقرة خفيفة لضغط زر */
  tap(): void {
    const t = this.now();
    this.bell(this.noteFreq(5, 2), t, 0.5, 0.07);
  }

  // ───────── التيار العصبي
  spikeFire(): void {
    const ctx = this.ctx;
    const t = this.now();
    // طقة كهربائية
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(380, t);
    o.frequency.exponentialRampToValueAtTime(2800, t + 0.11);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 2;
    const g = ctx.createGain();
    this.env(g, t, 0.5, 0.004, 0.2);
    o.connect(bp).connect(g).connect(this.nerveBus);
    o.start(t);
    o.stop(t + 0.3);
    this.crackle(t, 0.1, 0.4);
    this.boom(t, 220, 90, 0.3, 0.25);
    // سلك منزلق: صوت التيار على المحور
    this.stopSpikeGlide();
    const so = ctx.createOscillator();
    so.type = 'triangle';
    so.frequency.setValueAtTime(this.noteFreq(4, 1), t);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.16, t + 0.12);
    so.connect(sg).connect(this.nerveBus);
    so.start(t);
    this.spikeOsc = { osc: so, g: sg };
  }

  /** تقدّم الرأس 0..1: يرفع نغمة التيار. */
  spikeProgress(p: number): void {
    const s = this.spikeOsc;
    if (!s) return;
    const t = this.now();
    s.osc.frequency.setTargetAtTime(this.noteFreq(4, 1) * (1 + p * 1.2), t, 0.05);
  }

  stopSpikeGlide(): void {
    const s = this.spikeOsc;
    if (!s) return;
    const t = this.now();
    s.g.gain.cancelScheduledValues(t);
    s.g.gain.setTargetAtTime(0.0001, t, 0.12);
    s.osc.stop(t + 0.6);
    this.spikeOsc = null;
  }

  private crackle(t: number, dur: number, vol: number): void {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3800;
    const g = ctx.createGain();
    this.env(g, t, vol, 0.002, dur);
    s.connect(hp).connect(g).connect(this.nerveBus);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  /** عقدة رانفييه: نقرة قصيرة تعلو مع التقدّم. */
  node(i: number, n: number): void {
    const t = this.now();
    const k = n > 1 ? i / (n - 1) : 0;
    this.crackle(t, 0.035, 0.14);
    if (i % 2 === 0) this.bell(this.noteFreq(7 + Math.floor(k * 5), 2), t, 0.5, 0.05, this.nerveBus, 1.5);
  }

  /** وصول الشرارة لزر مشبكي. */
  arrive(i: number): void {
    const t = this.now();
    this.bell(this.noteFreq(3 + (i % 4) * 2, 1), t, 1.6, 0.09, this.nerveBus);
    this.boom(t, 160, 70, 0.18, 0.12);
    if (i === 0) this.stopSpikeGlide();
  }

  // ───────── المفاتيح
  /** صوت مفتاح حسب نوعه وحالته. */
  switchSound(kind: string, on: boolean, extra = 0): void {
    const t = this.now();
    switch (kind) {
      case 'sound':
        if (on) [0, 2, 4, 7].forEach((d, i) => this.bell(this.noteFreq(d, 1), t + i * 0.07, 1.8, 0.12));
        break;
      case 'rotate':
        this.whoosh(t, 0.7, on ? 300 : 1800, on ? 1800 : 300, 0.2, 1.4);
        this.bell(this.noteFreq(on ? 4 : 2, 1), t + 0.35, 0.9, 0.07);
        break;
      case 'current': {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(on ? 500 : 2200, t);
        o.frequency.exponentialRampToValueAtTime(on ? 2200 : 400, t + 0.14);
        const g = this.ctx.createGain();
        this.env(g, t, 0.18, 0.004, 0.18);
        o.connect(g).connect(this.fxBus);
        o.start(t);
        o.stop(t + 0.3);
        this.crackle(t, 0.08, 0.22);
        break;
      }
      case 'smoke': {
        const s = this.ctx.createBufferSource();
        s.buffer = this.noise;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(on ? 300 : 1400, t);
        lp.frequency.exponentialRampToValueAtTime(on ? 1400 : 280, t + 0.7);
        const g = this.ctx.createGain();
        this.env(g, t, 0.3, 0.3, 0.6);
        s.connect(lp).connect(g).connect(this.fxBus);
        s.start(t);
        s.stop(t + 1.2);
        break;
      }
      case 'paths':
        this.bell(this.noteFreq(on ? 7 : 4, 2), t, 1.8, 0.12, this.fxBus, 1.6);
        if (on) this.bell(this.noteFreq(11, 2), t + 0.12, 1.5, 0.08, this.fxBus, 1.6);
        break;
      case 'quality':
        this.bell(this.noteFreq(2 + extra * 2, 1), t, 1, 0.1);
        this.crackle(t, 0.04, 0.12);
        break;
      case 'lib':
        this.bell(this.noteFreq(extra % 9, 1 + (on ? 1 : 0)), t, on ? 1.4 : 0.8, on ? 0.12 : 0.07);
        if (!on) this.boom(t, 130, 60, 0.2, 0.1);
        break;
      case 'labels':
      case 'generic':
      default:
        this.bell(this.noteFreq(on ? 5 : 3, 2), t, 0.7, 0.08);
    }
  }

  /** صوت «تشغيل الصوت» نفسه (يتنادى بعد enable). */
  welcome(): void {
    this.switchSound('sound', true);
  }

  dispose(): void {
    this.ambient?.oscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        /* مو شغّال */
      }
    });
  }
}

export function audioConfigFrom(get: (k: string) => number | string): AudioConfig {
  return {
    master: Number(get('sound.master')),
    ambient: Number(get('sound.ambient')),
    effects: Number(get('sound.effects')),
    nerve: Number(get('sound.nerve')),
    scale: String(get('sound.scale')),
    root: Number(get('sound.root')),
    reverb: Number(get('sound.reverb')),
  };
}
