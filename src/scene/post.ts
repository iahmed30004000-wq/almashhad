import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 s(vec2 o){ return texture2D(tSrc, vUv + uTexel*o).rgb; }
void main(){
  vec3 a=s(vec2(-2.,2.)), b=s(vec2(0.,2.)), c=s(vec2(2.,2.));
  vec3 d=s(vec2(-2.,0.)), e=s(vec2(0.)), f=s(vec2(2.,0.));
  vec3 g=s(vec2(-2.,-2.)), h=s(vec2(0.,-2.)), i=s(vec2(2.,-2.));
  vec3 j=s(vec2(-1.,1.)), k=s(vec2(1.,1.)), l=s(vec2(-1.,-1.)), m=s(vec2(1.,-1.));
  vec3 col = e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125;
  if (uThreshold > 0.) {
    float w = smoothstep(uThreshold, uThreshold + 0.55, max(col.r, max(col.g, col.b)));
    col *= w;
  }
  gl_FragColor = vec4(col, 1.);
}`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uGain;
varying vec2 vUv;
vec3 s(vec2 o){ return texture2D(tSrc, vUv + uTexel*o).rgb; }
void main(){
  vec3 col = s(vec2(-1.,1.)) + s(vec2(0.,1.))*2. + s(vec2(1.,1.))
           + s(vec2(-1.,0.))*2. + s(vec2(0.))*4. + s(vec2(1.,0.))*2.
           + s(vec2(-1.,-1.)) + s(vec2(0.,-1.))*2. + s(vec2(1.,-1.));
  gl_FragColor = vec4(col/16.*uGain, 1.);
}`;

const COMP_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom, uExposure, uAberr, uVig, uGrain, uTime, uBlur, uFlash, uTaps, uUseBloom, uBio;
uniform vec2 uCenter, uRes;
uniform vec3 uFlashCol;
varying vec2 vUv;
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
void main(){
  vec2 uv = vUv;
  vec2 dir = uv - uCenter;
  float r2 = dot(dir, dir);
  vec2 ab = dir*(uAberr*(0.0016 + r2*0.012) + uBlur*0.35);
  vec3 col;
  col.r = texture2D(tScene, uv + ab).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - ab).b;
  if (uBlur > 0.002 && uTaps > 1.) {
    vec3 acc = vec3(0.);
    float wsum = 0.;
    for (int i = 0; i < 14; i++) {
      if (float(i) >= uTaps) break;
      float f = float(i)/uTaps;
      float w = 1. - f*0.55;
      acc += texture2D(tScene, uv - dir*uBlur*f).rgb*w;
      wsum += w;
    }
    vec3 bl = acc/wsum;
    col = mix(col, max(bl, col*0.35), clamp(uBlur*14., 0., 0.92));
  }
  if (uUseBloom > 0.5) {
    vec3 bloom = texture2D(tBloom, uv).rgb;
    col += bloom*uBloom;
  } else {
    // درجة خفيفة: توهّج تقريبي رخيص بعيّنات قليلة
    vec3 g = texture2D(tScene, uv + vec2(1.5, 0.)/uRes*3.).rgb + texture2D(tScene, uv - vec2(1.5, 0.)/uRes*3.).rgb
           + texture2D(tScene, uv + vec2(0., 1.5)/uRes*3.).rgb + texture2D(tScene, uv - vec2(0., 1.5)/uRes*3.).rgb;
    col += g*0.18*uBloom;
  }
  float fl = uFlash*(0.35 + 0.65*exp(-r2*4.5));
  col += uFlashCol*fl;
  col = 1. - exp(-col*uExposure*0.95);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  // تدرّج لوني: ظلال باردة وإضاءات دافئة، وأحيائي أدفأ بالعمق
  vec3 shadowTint = mix(vec3(0.90, 0.96, 1.10), vec3(1.06, 0.93, 1.02), uBio);
  col = mix(col*shadowTint, col*vec3(1.04, 1.0, 0.95), smoothstep(0.35, 0.95, lum));
  col = pow(col, vec3(0.94));
  col *= 1. - uVig*smoothstep(0.3, 1.15, length(uv - 0.5)*1.45);
  float n = h12(gl_FragCoord.xy + fract(uTime)*91.7);
  col += (n - 0.5)*(1.4/255. + uGrain*0.045*(1. - lum));
  gl_FragColor = vec4(max(col, 0.), 1.);
}`;

export interface PostParams {
  bloom: number;
  exposure: number;
  aberration: number;
  vignette: number;
  grain: number;
  time: number;
  blur: number;
  blurCenter: [number, number];
  taps: number;
  flash: number;
  flashColor: [number, number, number];
  bio: number;
}

export class Post {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private tri: THREE.Mesh;
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private comp: THREE.ShaderMaterial;
  rt: THREE.WebGLRenderTarget;
  private chain: THREE.WebGLRenderTarget[] = [];
  private levels = 5;
  private w = 1;
  private h = 1;
  private type: THREE.TextureDataType;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const half = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    this.type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.down = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: DOWN_FRAG, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0 } }, depthTest: false, depthWrite: false });
    this.up = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: UP_FRAG,
      uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    this.comp = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMP_FRAG,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloom: { value: 1 },
        uExposure: { value: 1 },
        uAberr: { value: 0.5 },
        uVig: { value: 0.5 },
        uGrain: { value: 0.3 },
        uTime: { value: 0 },
        uBlur: { value: 0 },
        uFlash: { value: 0 },
        uTaps: { value: 8 },
        uUseBloom: { value: 1 },
        uBio: { value: 0 },
        uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uRes: { value: new THREE.Vector2(1, 1) },
        uFlashCol: { value: new THREE.Color(1, 1, 1) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.tri = new THREE.Mesh(g, this.comp);
    this.tri.frustumCulled = false;
    this.scene.add(this.tri);
    this.rt = this.makeRT(1, 1);
  }

  private makeRT(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: this.type,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  /** حجم المخزن الفعلي بالبكسل، وعدد مستويات التوهج (0 = بلا). */
  resize(w: number, h: number, levels: number): void {
    if (this.rt && w === this.w && h === this.h && levels === this.levels && this.chain.length === levels) return;
    this.w = w;
    this.h = h;
    this.levels = levels;
    this.rt.dispose();
    this.rt = this.makeRT(w, h);
    this.chain.forEach((c) => c.dispose());
    this.chain = [];
    let cw = w;
    let ch = h;
    for (let i = 0; i < levels; i++) {
      cw = Math.max(2, Math.floor(cw / 2));
      ch = Math.max(2, Math.floor(ch / 2));
      this.chain.push(this.makeRT(cw, ch));
    }
    (this.comp.uniforms.uRes.value as THREE.Vector2).set(w, h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null, clear: boolean): void {
    this.tri.material = mat;
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear(true, false, false);
    this.renderer.render(this.scene, this.cam);
  }

  render(p: PostParams): void {
    const r = this.renderer;
    r.autoClear = false;
    const useBloom = this.levels > 0 && p.bloom > 0.001;
    if (useBloom) {
      let src: THREE.WebGLRenderTarget = this.rt;
      this.down.uniforms.uThreshold.value = 0.32;
      for (let i = 0; i < this.chain.length; i++) {
        const dst = this.chain[i];
        this.down.uniforms.tSrc.value = src.texture;
        (this.down.uniforms.uTexel.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
        this.pass(this.down, dst, true);
        this.down.uniforms.uThreshold.value = 0;
        src = dst;
      }
      for (let i = this.chain.length - 1; i > 0; i--) {
        const from = this.chain[i];
        const to = this.chain[i - 1];
        this.up.uniforms.tSrc.value = from.texture;
        (this.up.uniforms.uTexel.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
        this.up.uniforms.uGain.value = 1;
        this.pass(this.up, to, false);
      }
    }
    const u = this.comp.uniforms;
    u.tScene.value = this.rt.texture;
    u.tBloom.value = this.chain[0]?.texture ?? null;
    u.uUseBloom.value = useBloom ? 1 : 0;
    u.uBloom.value = p.bloom * (useBloom ? 0.5 : 0.8);
    u.uExposure.value = p.exposure;
    u.uAberr.value = p.aberration;
    u.uVig.value = p.vignette;
    u.uGrain.value = p.grain;
    u.uTime.value = p.time;
    u.uBlur.value = p.blur;
    u.uTaps.value = p.taps;
    u.uFlash.value = p.flash;
    u.uBio.value = p.bio;
    (u.uCenter.value as THREE.Vector2).set(p.blurCenter[0], p.blurCenter[1]);
    (u.uFlashCol.value as THREE.Color).setRGB(...p.flashColor);
    this.pass(this.comp, null, true);
  }

  get size(): [number, number] {
    return [this.w, this.h];
  }

  dispose(): void {
    this.rt.dispose();
    this.chain.forEach((c) => c.dispose());
    this.down.dispose();
    this.up.dispose();
    this.comp.dispose();
  }
}
