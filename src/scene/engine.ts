import * as THREE from 'three';
import { CATALOG, LIBRARY_IDS, libIndex } from '../settings/catalog';
import type { SettingsStore } from '../settings/store';
import { clamp, mulberry32, smoothstep, type V3 } from '../data/rng';
import { itemZoom, productZoom, regionZoom, type Item, type Product, type Region, type World } from '../data/model';
import { camDistance, layerTransforms, levelAlpha, LEVEL_COUNT, type Segment } from './depth';
import { PointsBuf, buildPoints, createShared, pointsMaterial, createLayerUniforms, type Shared } from './gl';
import { BG_FRAG, BG_VERT } from './shaders/materials';
import { DepthNavigator } from './navigator';
import { Post } from './post';
import { QualityController, pickInitialTier, type Tier } from './quality';
import { readPalette, type Palette } from './palette';
import type { Anchor, Layer } from './layers/layer';
import { UniverseLayer } from './layers/universe';
import { ProductLayer } from './layers/product';
import { RegionLayer } from './layers/region';
import { NeuronLayer } from './layers/neuron';

const BASE_FOV = 50;
/** شفافية التسخين: صغيرة جداً (ما بنشوفها) بس كافية عشان كل طبقة ترسم وتترجم برنامجها. */
const WARM_ALPHA = 0.02; // تقني: صغيرة بحيث ما تُرى، وكافية لتخلّي كل طبقة ترسم

export interface LabelOut {
  key: string;
  text: string;
  sub?: string;
  x: number;
  y: number;
  a: number;
  color?: string;
  kind: Anchor['kind'];
  state?: string;
}

export interface EngineEvents {
  transition?: (from: number, to: number, seconds: number) => void;
  settle?: (level: number) => void;
  quality?: (tier: Tier, reason: string) => void;
  /** كل إطار بزمنه الحقيقي (للفحص على الجهاز فقط) */
  frame?: (dt: number) => void;
  select?: (sel: { kind: 'path'; index: number } | null) => void;
  spike?: { fire?: () => void; node?: (i: number, n: number) => void; arrive?: (i: number) => void };
}

export interface PathNames {
  level: number;
  product?: string;
  productColor?: string;
  library?: string;
  libraryColor?: string;
  item?: Item;
}

interface Cfg {
  glow: number;
  exposure: number;
  nebula: number;
  stars: number;
  filament: number;
  grain: number;
  vignette: number;
  aberration: number;
  reduce: boolean;
  autoRotate: boolean;
  autoSpeed: number;
  inertia: number;
  cinema: number;
  current: boolean;
  currentSpeed: number;
  spikeEvery: number;
  smoke: boolean;
  smokeSpeed: number;
  sparks: boolean;
  paths: boolean;
  zoomIn: number;
  zoomOut: number;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly nav = new DepthNavigator();
  readonly world: World;
  readonly quality: QualityController;
  events: EngineEvents = {};
  time = 0;
  /** سرعة الإطار الحالية، لقراءة الاختبارات */
  stats = { fps: 60, frameMs: 0, calls: 0, tier: 'high' as Tier, dpr: 1, jsMs: 0 };

  private canvas: HTMLCanvasElement;
  private settings: SettingsStore;
  private scene = new THREE.Scene();
  private root = new THREE.Group();
  private camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 400);
  private bgScene = new THREE.Scene();
  private bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bgMat: THREE.ShaderMaterial;
  private shared: Shared;
  private palette: Palette;
  private post: Post;
  private layers: [UniverseLayer, ProductLayer, RegionLayer, NeuronLayer];
  private starfield: THREE.Points;
  private starfieldMat: THREE.ShaderMaterial;
  private cfg!: Cfg;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private libAlpha: number[] = new Array<number>(16).fill(1);
  private yaw = 0.35;
  private pitch = 0.22;
  private roll = 0;
  private yawVel = 0;
  private pitchVel = 0;
  private idleFor = 10;
  private intro = 0;
  private running = false;
  private raf = 0;
  private warming = false;
  private lastT = 0;
  private realDt = 1 / 60;
  private dragging = false;
  private focusScreen: [number, number] = [0.5, 0.5];
  private tmpV = new THREE.Vector3();
  private rootQuat = new THREE.Quaternion();
  private eulerTmp = new THREE.Euler();
  private mat4Tmp = new THREE.Matrix4();
  private quatTmp = new THREE.Quaternion();
  private bgQuat = new THREE.Quaternion();
  private bgMat3 = new THREE.Matrix3();
  private segsCache: (Segment | null)[] = [null, null, null];
  private flashColor: [number, number, number] = [1, 1, 1];
  private libVisible: boolean[] = [];
  private captureMode: boolean;
  selectedPath = -1;
  /** هوامش اللوحات (بكسل CSS): الكاميرا بتزيح المشهد عشان يضل ظاهر بجانب اللوحة */
  private inset = { bottom: 0, side: 0, top: 0 };
  private insetTarget = { bottom: 0, side: 0, top: 0 };

  constructor(canvas: HTMLCanvasElement, settings: SettingsStore, world: World, opts: { capture?: boolean } = {}) {
    this.canvas = canvas;
    this.settings = settings;
    this.world = world;
    this.captureMode = !!opts.capture;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false, depth: false, preserveDrawingBuffer: !!opts.capture });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 1);
    this.shared = createShared();
    this.palette = readPalette(settings);
    this.post = new Post(this.renderer);
    this.readCfg();

    const ctxInfo = this.gpuInfo();
    this.quality = new QualityController(this.qualityCfg(), pickInitialTier(ctxInfo));
    this.stats.tier = this.quality.tier;
    this.quality.onChange = (tier, _scale, reason) => {
      this.applyQuality();
      this.events.quality?.(tier, reason);
    };

    const deps = { shared: this.shared, palette: this.palette };
    this.layers = [new UniverseLayer(world, deps), new ProductLayer(world, deps), new RegionLayer(world, deps), new NeuronLayer(deps)];
    for (const l of this.layers) {
      l.group.matrixAutoUpdate = false;
      this.root.add(l.group);
    }
    this.scene.add(this.root);
    this.layers[3].events.fire = () => this.events.spike?.fire?.();
    this.layers[3].events.node = (i, n) => this.events.spike?.node?.(i, n);
    this.layers[3].events.arrive = (i) => this.events.spike?.arrive?.(i);

    // خلفية
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: BG_VERT,
      fragmentShader: BG_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uNebula: { value: 1 },
        uBio: { value: 0 },
        uAspect: { value: 1 },
        uDeep: { value: new THREE.Color() },
        uNebA: { value: new THREE.Color() },
        uNebB: { value: new THREE.Color() },
        uBioA: { value: new THREE.Color() },
        uBioB: { value: new THREE.Color() },
        uViewRot: { value: this.bgMat3 },
        uTan: { value: new THREE.Vector2(1, 1) },
        uDepth: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const bgMesh = new THREE.Mesh(g, this.bgMat);
    bgMesh.frustumCulled = false;
    this.bgScene.add(bgMesh);

    // حقل نجوم بعيد ثابت تقريباً
    const lu = createLayerUniforms();
    this.starfieldMat = pointsMaterial(this.shared, lu);
    const sb = new PointsBuf();
    const r = mulberry32(99);
    for (let i = 0; i < 7000; i++) {
      const z = r() * 2 - 1;
      const t = r() * Math.PI * 2;
      const s = Math.sqrt(1 - z * z);
      const d = 120;
      const c = r();
      const col: [number, number, number] = c < 0.7 ? [0.75, 0.82, 1] : c < 0.9 ? [1, 0.88, 0.75] : [0.9, 0.7, 1];
      sb.add([Math.cos(t) * s * d, Math.sin(t) * s * d, z * d], col, 0.25 + 0.75 * Math.pow(r(), 3), 0.1 + r() * r() * 0.5, r(), -1, r() < 0.03 ? 0.7 : 0);
    }
    this.starfield = buildPoints(sb, this.starfieldMat);
    this.starfield.renderOrder = -1;
    this.scene.add(this.starfield);

    this.nav.events.transition = (a, b, s) => this.events.transition?.(a, b, s);
    this.nav.events.settle = (l) => {
      if (l < 1 && this.selectedPath >= 0) this.selectPath(-1);
      this.events.settle?.(l);
    };

    settings.subscribe((key) => this.onSetting(key));
    this.libVisible = LIBRARY_IDS.map((id) => settings.bool(`lib.${id}.visible`));
    this.resize();
    this.applyQuality();
    this.syncShared();
  }

  /** وصف الجهاز والمعالج الرسومي (للجودة الأولى ولتقرير الأداء). */
  gpuInfo() {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    const nav = globalThis.navigator as unknown as { deviceMemory?: number };
    return { renderer, deviceMemory: nav.deviceMemory, cores: navigator.hardwareConcurrency, mobile: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) };
  }

  private qualityCfg() {
    const s = this.settings;
    return {
      mode: s.str('quality.mode') as 'auto' | Tier,
      targetFps: s.num('quality.targetFps'),
      downBelow: s.num('quality.downBelow'),
      downHold: s.num('quality.downHold'),
      upAbove: s.num('quality.upAbove'),
      upHold: s.num('quality.upHold'),
      minFps: s.num('quality.minFps'),
    };
  }

  private readCfg(): void {
    const s = this.settings;
    const reduceOS = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.cfg = {
      glow: s.num('look.glow'),
      exposure: s.num('look.exposure'),
      nebula: s.num('look.nebula'),
      stars: s.num('look.stars'),
      filament: s.num('look.filament'),
      grain: s.num('look.grain'),
      vignette: s.num('look.vignette'),
      aberration: s.num('look.aberration'),
      reduce: s.bool('motion.reduce') || reduceOS,
      autoRotate: s.bool('motion.autoRotate'),
      autoSpeed: s.num('motion.autoRotateSpeed'),
      inertia: s.num('motion.inertia'),
      cinema: s.num('motion.cinema'),
      current: s.bool('motion.current'),
      currentSpeed: s.num('motion.currentSpeed'),
      spikeEvery: s.num('motion.spikeEvery'),
      smoke: s.bool('motion.smoke'),
      smokeSpeed: s.num('motion.smokeSpeed'),
      sparks: s.bool('motion.sparks'),
      paths: s.bool('look.paths'),
      zoomIn: s.num('motion.zoomIn'),
      zoomOut: s.num('motion.zoomOut'),
    };
  }

  private onSetting(key: string): void {
    this.readCfg();
    if (key.startsWith('color.')) {
      this.palette = readPalette(this.settings);
      for (const l of this.layers) l.setPalette(this.palette);
    }
    if (key.startsWith('lib.')) this.libVisible = LIBRARY_IDS.map((id) => this.settings.bool(`lib.${id}.visible`));
    if (key.startsWith('quality.')) {
      this.quality.configure(this.qualityCfg());
      this.applyQuality();
    }
    if (key === 'look.stars') this.applyQuality();
    this.syncShared();
  }

  private syncShared(): void {
    const sh = this.shared;
    const c = this.cfg;
    sh.uSmokeOn.value = c.smoke ? 1 : 0;
    sh.uSmokeSpeed.value = c.smokeSpeed * (c.reduce ? 0.3 : 1);
    sh.uPulseOn.value = c.sparks ? 1 : 0;
    sh.uPulseSpeed.value = c.currentSpeed;
    sh.uTwinkle.value = c.reduce ? 0 : 1;
    sh.uWinner.value.setRGB(...this.palette.winner);
    sh.uRefused.value.setRGB(...this.palette.refused);
    sh.uPulseCol.value.setRGB(...this.palette.spark);
    this.layers[3].cycleEvery = c.spikeEvery;
    this.layers[1].setPathsVisible(c.paths);
    this.nav.setDurations(c.reduce ? Math.min(0.9, c.zoomIn) : c.zoomIn, c.reduce ? Math.min(0.8, c.zoomOut) : c.zoomOut);
    const u = this.bgMat.uniforms;
    u.uDeep.value.setRGB(...this.palette.bgDeep);
    u.uNebA.value.setRGB(...this.palette.nebA);
    u.uNebB.value.setRGB(...this.palette.nebB);
    u.uBioA.value.setRGB(...this.palette.bioA);
    u.uBioB.value.setRGB(...this.palette.bioB);
  }

  // ───────── الجودة والحجم
  private tierValue(prefix: string): number {
    const t = this.quality.tier;
    const key = `quality.${prefix}${t === 'high' ? 'High' : t === 'medium' ? 'Medium' : 'Low'}`;
    return this.settings.num(key);
  }

  private applyQuality(): void {
    const s = this.settings;
    const t = this.quality.tier;
    const maxDpr = t === 'high' ? s.num('quality.dprHigh') : t === 'medium' ? s.num('quality.dprMedium') : s.num('quality.dprLow');
    const native = window.devicePixelRatio || 1;
    this.dpr = Math.max(0.5, Math.min(native, maxDpr) * this.quality.resScale);
    const density = (t === 'high' ? 1 : t === 'medium' ? s.num('quality.densityMedium') : s.num('quality.densityLow')) * this.cfg.stars;
    for (const l of this.layers) l.setDensity(density);
    this.layers[3].setSteps(this.tierValue('smoke'));
    this.stats.tier = t;
    this.resize();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(2, Math.floor(rect.width || window.innerWidth));
    const cssH = Math.max(2, Math.floor(rect.height || window.innerHeight));
    this.w = cssW;
    this.h = cssH;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(cssW, cssH, false);
    const bw = Math.max(2, Math.floor(cssW * this.dpr));
    const bh = Math.max(2, Math.floor(cssH * this.dpr));
    this.post.resize(bw, bh, Math.round(this.tierValue('bloom')));
    this.camera.aspect = cssW / cssH;
    this.camera.updateProjectionMatrix();
    this.stats.dpr = this.dpr;
    this.shared.uMinPx.value = 1.35 * this.dpr;
    this.shared.uMaxPx.value = 110 * this.dpr;
    this.shared.uGlowSpread.value = 3.2;
    this.layers[3].setLandscape(cssW / cssH > 1.15);
  }

  /** اللوحة تغطي bottom من تحت أو side من اليمين: انزح المشهد للمساحة الباقية. */
  setInsets(bottom: number, side: number, top = 0, instant = false): void {
    this.insetTarget = { bottom, side, top };
    if (instant) this.inset = { bottom, side, top };
  }

  /** موقع عنصر المستوى على الشاشة (بكسل CSS)، للتصوير الآلي ودليل اللمس. */
  anchorScreen(level: number, index: number): { x: number; y: number } | null {
    const a = this.layers[level].anchors()[index];
    if (!a) return null;
    const p = this.project(level, a.pos);
    const r = this.canvas.getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  }

  canvasRect(): DOMRect {
    return this.canvas.getBoundingClientRect();
  }
  insetBottom(): number {
    return this.insetTarget.bottom;
  }

  get aspect(): number {
    return this.w / this.h;
  }

  // ───────── المسار والأسماء
  private product(): Product | null {
    const i = this.nav.path[0];
    return i === null ? null : (this.world.products[i] ?? null);
  }
  private region(): Region | null {
    const p = this.product();
    const i = this.nav.path[1];
    return p && i !== null ? (p.regions[i] ?? null) : null;
  }
  private item(): Item | null {
    const r = this.region();
    const i = this.nav.path[2];
    return r && i !== null ? (r.items[i] ?? null) : null;
  }

  names(): PathNames {
    const p = this.product();
    const r = this.region();
    const it = this.item();
    return {
      level: this.nav.level,
      product: p?.name,
      productColor: p ? this.palette.productHex[p.id] : undefined,
      library: r?.name,
      libraryColor: r ? this.palette.libHex[r.lib] : undefined,
      item: it ?? undefined,
    };
  }

  /** مسار جاهز بالأسماء حتى لو بنص انتقال (للشريط العلوي). */
  currentItem(): Item | null {
    return this.item();
  }
  get neuron(): NeuronLayer {
    return this.layers[3];
  }

  // ───────── حلقة التشغيل
  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) {
        this.lastT = now;
        return;
      }
      const raw = (now - this.lastT) / 1000;
      this.lastT = now;
      this.realDt = raw;
      this.quality.feed(raw);
      this.step(Math.min(0.1, raw));
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /**
   * تسخين: يرسم كل مستوى مرة وحدة (بشفافية صغيرة جداً) قبل ما المستخدم يشوف أي شي.
   * أول استعمال لكل برنامج شيدر ولكل حالة رسم بيكلّف ترجمة ببرنامج التشغيل (ثانية على لابتوب أحمد: أول ثانية بالكون،
   * أول دخول للمنتج، وأعمق مستوى). هون بتصير والشاشة لسا سودا قبل المقدمة، مش وسط الحركة.
   */
  warmUp(): void {
    if (this.warming) return;
    this.warming = true;
    const intro = this.intro;
    this.intro = 1;
    try {
      this.update(0);
      this.draw();
      this.renderer.getContext().finish();
      this.renderer.setRenderTarget(null);
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.clear(true, false, false); // الشاشة ترجع سودا قبل المقدمة
    } catch (e) {
      console.warn('warmUp', e); // التسخين تحسين: فشله ما بيوقّع التطبيق
    } finally {
      this.warming = false;
      this.intro = intro;
      this.update(0); // بيرجّع الطبقات العميقة فاضية ويبدأ العرض من الكون
    }
  }

  /** إطار واحد بزمن dt. بالتصوير بيجي بخطوات ثابتة. */
  step(dt: number): void {
    const t0 = performance.now();
    this.update(dt);
    this.draw();
    this.stats.jsMs += (performance.now() - t0 - this.stats.jsMs) * 0.1;
    this.stats.frameMs += (dt * 1000 - this.stats.frameMs) * 0.1;
    this.stats.fps = this.quality.fps;
    this.stats.calls = this.renderer.info.render.calls;
    this.events.frame?.(this.realDt > 0 ? this.realDt : dt);
  }

  private update(dt: number): void {
    const c = this.cfg;
    this.time += dt;
    this.intro = Math.min(1, this.intro + dt / (c.reduce ? 0.8 : 3.4));
    this.nav.update(dt);

    // المسار ← محتوى الطبقات
    // أثناء التسخين: أول منتج/مكتبة/عنصر عشان كل المستويات ترسم مرة
    const wProd = this.warming ? (this.world.products.find((p) => p.regions.some((r) => r.items.length > 0)) ?? null) : null;
    const wReg = wProd?.regions.find((r) => r.items.length > 0) ?? null;
    const prod = this.warming ? wProd : this.product();
    const reg = this.warming ? wReg : this.region();
    const item = this.warming ? (wReg?.items[0] ?? null) : this.item();
    this.layers[1].setProduct(prod);
    this.layers[2].setRegion(reg);
    this.layers[3].setItem(item, reg?.lib ?? 'hooks');

    // دوران: سحب + قصور ذاتي + دوران تلقائي
    this.idleFor += dt;
    if (!this.dragging) {
      this.yaw += this.yawVel * dt;
      this.pitch += this.pitchVel * dt;
      const damp = Math.pow(c.inertia, dt * 60);
      this.yawVel *= damp;
      this.pitchVel *= damp;
      if (c.autoRotate && !c.reduce && this.idleFor > 1.4 && this.nav.settled) this.yaw += c.autoSpeed * dt * (this.nav.level === 3 ? 0.35 : 1);
    }
    this.pitch = clamp(this.pitch, -1.25, 1.25);
    // الرجوع الناعم للميلان المريح عند الهدوء
    if (!this.dragging && this.idleFor > 3 && !c.reduce) this.pitch += (0.2 - this.pitch) * Math.min(1, dt * 0.15);
    const speedN = c.reduce ? 0 : clamp(Math.abs(this.nav.velocity) / 0.8, 0, 1);
    this.roll += (0 - this.roll) * Math.min(1, dt * 1.2);
    const rollShow = this.roll + c.cinema * 0.045 * Math.sin(this.time * 0.9) * speedN + c.cinema * 0.03 * this.nav.velocity * (c.reduce ? 0 : 1);
    this.rootQuat.setFromEuler(this.eulerTmp.set(this.pitch, this.yaw, rollShow, 'YXZ'));
    this.root.quaternion.copy(this.rootQuat);

    // نقل الطبقات
    const segs = this.segsCache;
    segs[0] = prod ? { focus: prod.pos, zoom: productZoom(prod) } : null;
    segs[1] = reg ? { focus: reg.pos, zoom: regionZoom(reg) } : null;
    segs[2] = item ? { focus: item.pos, zoom: itemZoom(item) } : null;
    const D = this.nav.D;
    const xf = layerTransforms(D, segs);
    const have = [true, !!prod, !!reg, !!item];
    for (let k = 0; k < LEVEL_COUNT; k++) {
      const l = this.layers[k] as Layer;
      l.group.position.set(xf[k].offset[0], xf[k].offset[1], xf[k].offset[2]);
      l.group.scale.setScalar(xf[k].scale);
      l.group.updateMatrix();
      const alpha = this.warming ? WARM_ALPHA : have[k] ? levelAlpha(k, D) : 0;
      l.group.visible = alpha > 0.003;
      l.uniforms.uFade.value = alpha * (k === 0 ? 1 : 1);
      l.uniforms.uScale.value = xf[k].scale;
      const seg = k < 3 ? segs[k] : null;
      if (seg) {
        l.uniforms.uFocus.value.set(seg.focus[0], seg.focus[1], seg.focus[2]);
        l.uniforms.uDim.value = smoothstep(k + 0.05, k + 0.8, D);
      } else l.uniforms.uDim.value = 0;
    }
    this.root.updateMatrixWorld(true);

    // كاميرا
    const tanH = Math.tan((BASE_FOV * Math.PI) / 360);
    const asp = this.aspect;
    const ik = Math.min(1, dt * 6);
    this.inset.bottom += (this.insetTarget.bottom - this.inset.bottom) * ik;
    this.inset.side += (this.insetTarget.side - this.inset.side) * ik;
    this.inset.top += (this.insetTarget.top - this.inset.top) * ik;
    const fh = Math.max(0.3, (this.h - this.inset.bottom - this.inset.top) / this.h);
    const fw = Math.max(0.3, (this.w - this.inset.side) / this.w);
    const fit = (hh: number, hw: number) => Math.max(hh / (tanH * fh), hw / (tanH * asp * fw));
    const portrait = asp < 1.15;
    const fits = [fit(11.5, 10.6), fit(9, 8), fit(9.6, 6.8), portrait ? fit(14.6, 8.2) : fit(8.2, 14.6)];
    const introEase = 1 - Math.pow(1 - this.intro, 3);
    let dist = camDistance(D, fits) * (0.62 + 0.38 * introEase);
    const punch = c.reduce ? 0 : smoothstep(0.05, 0.9, Math.abs(this.nav.velocity)) * c.cinema;
    const fov = BASE_FOV + 15 * punch;
    this.camera.fov = fov;
    this.camera.setViewOffset(this.w, this.h, this.inset.side / 2, (this.inset.bottom - this.inset.top) / 2, this.w, this.h);
    this.camera.updateProjectionMatrix();
    // انزياح مركز الكتلة البصري للعصبون
    const off = this.layers[3].centerOffset();
    const w3 = smoothstep(2.25, 3, D);
    const shake = c.reduce ? 0 : c.cinema * 0.06 * speedN;
    const sx = off[0] * w3 + Math.sin(this.time * 31) * shake;
    const sy = off[1] * w3 + Math.cos(this.time * 27) * shake;
    // الـ 7.5 أعلاه معناها مركز العصبون بإحداثيات الطبقة 3 (مقياسها 1 عند D=3)
    dist = Math.max(dist, 4);
    this.camera.position.set(sx, sy, dist);
    this.camera.lookAt(sx, sy, 0);
    this.camera.updateMatrixWorld(true);
    this.camera.matrixWorldInverse.copy(this.camera.matrixWorld).invert();

    // مشتركات
    const sh = this.shared;
    sh.uTime.value = this.time;
    const res = this.post.size;
    sh.uRes.value.set(res[0], res[1]);
    sh.uPersp.value = res[1] / (2 * Math.tan((fov * Math.PI) / 360));
    sh.uNear.value = 1.4;
    for (let i = 0; i < LIBRARY_IDS.length; i++) {
      const target = this.libVisible[i] ? 1 : 0.05;
      this.libAlpha[i] += (target - this.libAlpha[i]) * Math.min(1, dt * 5.5);
      sh.uLibAlpha.value[i] = this.libAlpha[i];
    }
    for (const l of this.layers) l.update({ time: this.time, dt, quality: { density: 1 }, settings: { current: c.current, sparks: c.sparks }, camera: this.camera });

    // الوميض بنقطة العبور بين مستويين + مركز الاندفاع
    this.focusScreen = [0.5, 0.5];
    const lvl = Math.min(2, Math.floor(D));
    const sg = segs[lvl];
    if (sg && D % 1 > 0) {
      const l = this.layers[lvl];
      this.tmpV.set(sg.focus[0], sg.focus[1], sg.focus[2]).applyMatrix4(l.group.matrixWorld).project(this.camera);
      this.focusScreen = [clamp(this.tmpV.x * 0.5 + 0.5, 0.05, 0.95), clamp(this.tmpV.y * 0.5 + 0.5, 0.05, 0.95)];
      const child = lvl === 0 ? this.palette.product[prod?.id ?? ''] : this.palette.lib[reg?.lib ?? 'hooks'];
      this.flashColor = (child ?? [1, 1, 1]).map((v) => 0.35 + 0.65 * v) as [number, number, number];
    }
  }

  private draw(): void {
    const c = this.cfg;
    const D = this.nav.D;
    const speedN = c.reduce ? 0 : clamp(Math.abs(this.nav.velocity) / 0.8, 0, 1);
    // وميض أثناء العبور بين المستويات
    let flash = 0;
    for (let k = 0; k < LEVEL_COUNT - 1; k++) flash += Math.exp(-Math.pow((D - (k + 0.55)) / 0.12, 2));
    flash *= c.cinema * 0.55 * smoothstep(0.1, 0.55, speedN);
    const tier = this.quality.tier;
    const taps = Math.round(this.tierValue('taps'));
    const blur = c.cinema * 0.1 * Math.pow(speedN, 1.15) * (taps > 0 ? 1 : 0);
    const introFade = smoothstep(0, 0.38, this.intro);
    const introGlow = 1 + (1 - smoothstep(0.1, 0.9, this.intro)) * 0.9;

    const u = this.bgMat.uniforms;
    u.uTime.value = this.time;
    u.uNebula.value = this.cfg.nebula * introFade;
    u.uBio.value = smoothstep(1.4, 3, D);
    u.uDepth.value = D;
    const asp = this.aspect;
    const tanH = Math.tan((this.camera.fov * Math.PI) / 360);
    (u.uTan.value as THREE.Vector2).set(tanH * asp, tanH);
    this.bgQuat.identity().slerp(this.rootQuat, 0.4).invert();
    this.bgMat3.setFromMatrix4(this.mat4Tmp.makeRotationFromQuaternion(this.bgQuat));

    this.starfield.quaternion.copy(this.quatTmp.identity().slerp(this.rootQuat, 0.55));
    this.starfield.scale.setScalar(1 + 0.12 * D);
    this.starfieldMat.uniforms.uFade.value = 0.9 * introFade * (1 - 0.35 * smoothstep(1.5, 3, D));
    this.starfieldMat.uniforms.uScale.value = 1;
    this.starfield.updateMatrixWorld(true);

    const r = this.renderer;
    r.setRenderTarget(this.post.rt);
    r.setClearColor(0x000000, 1);
    r.clear(true, false, false);
    r.render(this.bgScene, this.bgCam);
    // خفّض سطوع كل الطبقات أثناء المقدمة
    for (const l of this.layers) l.uniforms.uFade.value *= introFade;
    r.render(this.scene, this.camera);
    this.post.render({
      bloom: c.glow * introGlow,
      exposure: c.exposure * (0.85 + 0.15 * introFade),
      aberration: c.aberration,
      vignette: c.vignette,
      grain: c.grain * (c.reduce ? 0.5 : 1),
      time: this.time,
      blur,
      blurCenter: this.focusScreen,
      taps,
      flash,
      flashColor: this.flashColor,
      bio: smoothstep(1.6, 3, D),
    });
    void tier;
  }

  // ───────── إسقاط ولمس
  private anchorsOf(level: number): Anchor[] {
    const a = this.layers[level].anchors();
    if (level === 1) {
      const p = this.product();
      return a.filter((x, i) => !p || i >= p.regions.length || this.libVisible[libIndex(p.regions[i].lib)]);
    }
    return a;
  }

  private project(level: number, pos: V3): { x: number; y: number; z: number } {
    const l = this.layers[level];
    this.tmpV.set(pos[0], pos[1], pos[2]).applyMatrix4(l.group.matrixWorld).project(this.camera);
    return { x: (this.tmpV.x * 0.5 + 0.5) * this.w, y: (1 - (this.tmpV.y * 0.5 + 0.5)) * this.h, z: this.tmpV.z };
  }

  private anchorRadiusPx(level: number, a: Anchor): number {
    const l = this.layers[level];
    const s = l.group.scale.x;
    const dist = this.camera.position.length();
    const persp = this.h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    return (a.radius * s * persp) / Math.max(dist, 0.1);
  }

  /** أقرب عنصر مختار بالمستوى الحالي لنقطة بالشاشة (بكسل CSS). */
  pickAt(clientX: number, clientY: number, level = Math.floor(this.nav.D + 0.5)): { index: number; anchor: Anchor } | null {
    if (level > 2) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const full = this.layers[level].anchors();
    let best: { index: number; anchor: Anchor } | null = null;
    let bestScore = Infinity;
    const prod = this.product();
    full.forEach((a, i) => {
      if (a.kind === 'usedBy') return;
      if (level === 1 && prod && i < prod.regions.length && !this.libVisible[libIndex(prod.regions[i].lib)]) return;
      const p = this.project(level, a.pos);
      if (p.z > 1) return;
      const d = Math.hypot(p.x - x, p.y - y);
      const rpx = Math.max(this.anchorRadiusPx(level, a), 22);
      const score = d / rpx;
      if (d < Math.max(rpx * 1.35, 46) && score < bestScore) {
        bestScore = score;
        best = { index: i, anchor: a };
      }
    });
    return best;
  }

  /** لمسة: ادخل للعنصر المختار، وعند العصبون أطلق شرارة. */
  tapAt(clientX: number, clientY: number): 'enter' | 'fire' | 'select' | 'none' {
    this.idleFor = 0;
    if (!this.nav.settled) return 'none';
    const L = this.nav.level;
    if (L === 3) {
      this.layers[3].fire();
      return 'fire';
    }
    const hit = this.pickAt(clientX, clientY, L);
    if (!hit) {
      if (this.selectedPath >= 0) this.selectPath(-1);
      return 'none';
    }
    if (hit.anchor.kind === 'path') {
      this.selectPath(this.selectedPath === hit.index - (this.product()?.regions.length ?? 0) ? -1 : hit.index - (this.product()?.regions.length ?? 0));
      return 'select';
    }
    return this.nav.enter(hit.index) ? 'enter' : 'none';
  }

  /** أقرب ابن لنقطة بالشاشة (لمركز القرص). */
  private childNear(level: number, cx: number, cy: number): number | null {
    const hit = this.pickAt(cx, cy, level);
    if (hit) return hit.index;
    // مفيش قريب: خد الأقرب للمركز بدون حد
    const anchors = this.layers[level].anchors();
    const prod = this.product();
    let best: number | null = null;
    let bd = Infinity;
    anchors.forEach((a, i) => {
      if (a.kind === 'usedBy') return;
      if (level === 1 && prod && i >= prod.regions.length) return;
      if (level === 1 && prod && !this.libVisible[libIndex(prod.regions[i].lib)]) return;
      const rect = this.canvas.getBoundingClientRect();
      const p = this.project(level, a.pos);
      const d = Math.hypot(p.x + rect.left - cx, p.y + rect.top - cy);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  // مدخلات المستخدم (بتناديها طبقة اللمس)
  dragStart(): void {
    this.dragging = true;
    this.yawVel = 0;
    this.pitchVel = 0;
    this.idleFor = 0;
  }
  dragMove(dx: number, dy: number, dt: number): void {
    this.idleFor = 0;
    const k = 0.0062;
    const sgn = this.nav.level === 3 && this.aspect > 1.15 ? 1 : 1;
    this.yaw += dx * k * sgn;
    this.pitch += dy * k;
    if (dt > 0) {
      this.yawVel += (((dx * k) / dt) - this.yawVel) * 0.5;
      this.pitchVel += (((dy * k) / dt) - this.pitchVel) * 0.5;
    }
  }
  dragEnd(): void {
    this.dragging = false;
    this.idleFor = 0;
  }
  twist(dAngle: number): void {
    this.roll += dAngle;
    this.idleFor = 0;
  }
  /** تغيير العمق من القرص أو العجلة. */
  zoomBy(delta: number, cx: number, cy: number): void {
    this.idleFor = 0;
    this.nav.dragDepth(delta, (level) => this.childNear(level, cx, cy));
  }
  zoomEnd(): void {
    this.nav.endGesture();
  }

  selectPath(i: number): void {
    this.selectedPath = i;
    this.layers[1].setSelectedPath(i);
    this.events.select?.(i >= 0 ? { kind: 'path', index: i } : null);
  }

  goUp(): boolean {
    return this.nav.exit();
  }
  goLevel(l: number): boolean {
    return this.nav.goTo(l);
  }

  // ───────── الأسماء على الشاشة
  labels(): LabelOut[] {
    if (!this.settings.bool('look.labels')) return [];
    const D = this.nav.D;
    const out: LabelOut[] = [];
    const hidden = (x: number, y: number) => out.some((o) => Math.abs(o.x - x) < 70 && Math.abs(o.y - y) < 24);
    for (let k = 0; k < 4; k++) {
      const a = 1 - smoothstep(0.1, 0.42, Math.abs(D - k));
      if (a < 0.02) continue;
      const anchors = k === 3 ? this.layers[3].anchors() : this.anchorsOf(k);
      const cand = anchors
        .map((an) => {
          const p = this.project(k, an.pos);
          return { an, p, d: Math.hypot(p.x - this.w / 2, p.y - this.h / 2) };
        })
        .filter((c) => c.p.z < 1 && c.p.x > 8 && c.p.x < this.w - 8 && c.p.y > 70 && c.p.y < this.h - 60);
      const prio = (c: (typeof cand)[number]) => (c.an.kind === 'usedBy' ? -1 : 0) + (c.an.state === 'win' ? -0.4 : 0) + c.d / 1000;
      cand.sort((p1, p2) => prio(p1) - prio(p2));
      const limit = k === 2 ? 11 : 12;
      let n = 0;
      for (const c of cand) {
        if (n >= limit) break;
        if (hidden(c.p.x, c.p.y)) continue;
        out.push({ key: `${k}:${c.an.id}`, text: c.an.text, sub: c.an.sub, x: c.p.x, y: c.p.y, a, color: c.an.color, kind: c.an.kind, state: c.an.state });
        n++;
      }
    }
    return out;
  }

  /** اسم مختصر للمنتج والمكتبة لشريط المسار حتى أثناء الانتقال. */
  breadcrumb(): { product?: string; productColor?: string; library?: string; libraryColor?: string; item?: string; level: number; D: number } {
    const n = this.names();
    const showLevel = this.nav.D;
    return {
      level: Math.round(showLevel),
      D: showLevel,
      product: showLevel > 0.5 ? n.product : undefined,
      productColor: n.productColor,
      library: showLevel > 1.5 ? n.library : undefined,
      libraryColor: n.libraryColor,
      item: showLevel > 2.5 ? n.item?.name : undefined,
    };
  }

  /** للتصوير الآلي: ضبط مباشر بدون انتقال. */
  jumpTo(productIndex: number | null, regionIndex: number | null, itemIndex: number | null): void {
    this.nav.jump([productIndex, productIndex === null ? null : regionIndex, regionIndex === null ? null : itemIndex]);
  }

  setRotation(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.yawVel = 0;
    this.pitchVel = 0;
  }
  skipIntro(): void {
    this.intro = 1;
  }

  get tier(): Tier {
    return this.quality.tier;
  }
  get catalogProducts() {
    return CATALOG.products;
  }
  dispose(): void {
    this.stop();
    this.post.dispose();
    this.renderer.dispose();
  }
}

