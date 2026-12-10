// الجودة التلقائية: بتنزل درجة لما الإطارات تهبط وبتطلع لما يثبت الأداء. كل العتبات من الإعدادات.
export type Tier = 'high' | 'medium' | 'low';
export const TIERS: Tier[] = ['low', 'medium', 'high'];

export interface QualityConfig {
  mode: 'auto' | Tier;
  targetFps: number;
  downBelow: number; // نسبة من الهدف
  downHold: number; // ثانية
  upAbove: number;
  upHold: number;
  minFps: number;
}

export interface GpuInfo {
  renderer: string;
  deviceMemory?: number;
  cores?: number;
  mobile?: boolean;
}

/** اختيار الدرجة الأولى من نوع المعالج الرسومي. جهاز أحمد (أدرينو 8xx) = عالية. */
export function pickInitialTier(info: GpuInfo): Tier {
  const r = info.renderer.toLowerCase();
  if (/swiftshader|llvmpipe|software|softpipe|basic render/.test(r)) return 'low';
  if (/adreno.*\b(7[4-9]\d|8\d\d)\b|apple (a1[5-9]|m\d)|apple gpu|nvidia|geforce|radeon|arc\b|mali-g(7[1-9]\d|9\d\d)|immortalis/.test(r)) return 'high';
  if (/adreno.*\b(6[5-9]\d|7[0-3]\d)\b|mali-g(5|6|7)\d?/.test(r)) return 'medium';
  if (info.mobile) return (info.deviceMemory ?? 4) >= 6 ? 'medium' : 'low';
  return 'medium';
}

export class QualityController {
  tier: Tier;
  /** معامل دقة إضافي (≤1) للطوارئ بعد الدرجة الخفيفة: يضمن ما ننزل تحت الحد الأدنى للإطارات */
  resScale = 1;
  private cfg: QualityConfig;
  private lowTime = 0;
  private highTime = 0;
  private cooldown = 0;
  private failedUps = 0;
  private ceiling: Tier = 'high';
  private emaFps = 60;
  private warm = 1.2;
  onChange: (tier: Tier, resScale: number, reason: string) => void = () => {};

  constructor(cfg: QualityConfig, initial: Tier) {
    this.cfg = cfg;
    this.tier = cfg.mode === 'auto' ? initial : cfg.mode;
  }

  configure(cfg: QualityConfig): void {
    const was = this.cfg.mode;
    this.cfg = cfg;
    if (cfg.mode !== 'auto') {
      if (this.tier !== cfg.mode || this.resScale !== 1) {
        this.tier = cfg.mode;
        this.resScale = 1;
        this.onChange(this.tier, this.resScale, 'manual');
      }
    } else if (was !== 'auto') {
      this.lowTime = this.highTime = 0;
      this.failedUps = 0;
      this.ceiling = 'high';
    }
  }

  get fps(): number {
    return this.emaFps;
  }

  /** نادِها كل إطار بالزمن الحقيقي. */
  feed(dt: number): void {
    if (dt <= 0 || dt > 0.5) return; // تبويب مخفي أو توقف
    if (this.warm > 0) {
      this.warm -= dt;
      return;
    }
    const inst = 1 / dt;
    this.emaFps += (inst - this.emaFps) * Math.min(1, dt * 1.6);
    if (this.cfg.mode !== 'auto') return;
    const target = this.cfg.targetFps;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.emaFps < target * this.cfg.downBelow) {
      this.lowTime += dt;
      this.highTime = 0;
      if (this.lowTime >= this.cfg.downHold) this.stepDown();
    } else if (this.emaFps > target * this.cfg.upAbove) {
      this.highTime += dt;
      this.lowTime = 0;
      if (this.highTime >= this.cfg.upHold && this.cooldown <= 0) this.stepUp();
    } else {
      this.lowTime = Math.max(0, this.lowTime - dt);
      this.highTime = Math.max(0, this.highTime - dt * 0.5);
    }
  }

  private reset(): void {
    this.lowTime = 0;
    this.highTime = 0;
    this.warm = 0.8;
    this.emaFps = this.cfg.targetFps * 0.9;
  }

  private stepDown(): void {
    const i = TIERS.indexOf(this.tier);
    if (i > 0) {
      const from = this.tier;
      this.tier = TIERS[i - 1];
      this.ceiling = from; // الدرجة اللي فشلت: ما نرجع لها بسهولة
      this.failedUps++;
      this.cooldown = this.cfg.upHold * Math.min(4, 1 + this.failedUps);
      this.reset();
      this.onChange(this.tier, this.resScale, `هبوط الإطارات إلى ${Math.round(this.emaFps)}`);
    } else if (this.emaFps < this.cfg.minFps * 1.15 && this.resScale > 0.55) {
      this.resScale = Math.max(0.55, this.resScale * 0.85);
      this.reset();
      this.onChange(this.tier, this.resScale, 'تخفيض الدقة للطوارئ');
    }
  }

  private stepUp(): void {
    if (this.resScale < 1) {
      this.resScale = Math.min(1, this.resScale / 0.85);
      this.reset();
      this.onChange(this.tier, this.resScale, 'استرجاع الدقة');
      return;
    }
    const i = TIERS.indexOf(this.tier);
    if (i < TIERS.length - 1 && i + 1 < TIERS.indexOf(this.ceiling) + (this.failedUps < 2 ? 1 : 0)) {
      this.tier = TIERS[i + 1];
      this.reset();
      this.onChange(this.tier, this.resScale, 'ثبات الإطارات');
    } else {
      this.highTime = 0;
    }
  }
}
