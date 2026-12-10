import { COMMON_UNIFORMS, NOISE, VOLUME } from './common';

/** ═════════ نجوم (نقاط) ═════════ */
export const POINTS_VERT = /* glsl */ `
${COMMON_UNIFORMS}
attribute vec4 aCol;   // rgb + سطوع
attribute vec4 aInfo;  // حجم، طور، مكتبة (-1 = بلا)، وهج
uniform float uFade, uScale, uDim, uFocusR, uMaxPx, uMinPx, uTwinkle;
uniform vec3 uFocus;
varying vec4 vCol;
varying float vFlare;
void main(){
  vec4 mv = modelViewMatrix*vec4(position,1.);
  float dist = max(-mv.z, 0.01);
  float px = aInfo.x*uScale*uPersp/dist;
  float tw = 1. - uTwinkle*0.4*(0.5+0.5*sin(uTime*(1.1+aInfo.y*2.3)+aInfo.y*61.));
  float la = aInfo.z < 0. ? 1. : uLibAlpha[int(aInfo.z+0.5)];
  float nearF = smoothstep(uNear, uNear*3., dist);
  float dim = 1. - uDim*smoothstep(0., uFocusR, distance(position,uFocus))*0.8;
  float a = aCol.a*uFade*la*tw*nearF*dim;
  float sz = clamp(px, uMinPx, uMaxPx);
  if (px < uMinPx) a *= (px/uMinPx)*(px/uMinPx);
  vCol = vec4(aCol.rgb, a);
  vFlare = aInfo.w;
  gl_PointSize = sz;
  gl_Position = projectionMatrix*mv;
}`;
export const POINTS_FRAG = /* glsl */ `
varying vec4 vCol;
varying float vFlare;
void main(){
  vec2 c = gl_PointCoord*2.-1.;
  float d2 = dot(c,c);
  if (d2 > 1.) discard;
  float core = exp(-d2*9.);
  float halo = exp(-sqrt(d2)*3.4)*0.32;
  float fl = vFlare*(exp(-abs(c.x)*16.)*exp(-abs(c.y)*2.2)+exp(-abs(c.y)*16.)*exp(-abs(c.x)*2.2))*0.55;
  vec3 col = mix(vCol.rgb, vec3(1.), core*0.55)*(core+halo+fl);
  gl_FragColor = vec4(col*vCol.a, 1.);
}`;

/** ═════════ شرائط متوهجة (خيوط، محاور، تشعبات) ═════════ */
export const RIBBON_VERT = /* glsl */ `
${COMMON_UNIFORMS}
attribute vec2 corner;   // x: 0..1 على طول الشريط، y: -1..1 بالعرض
attribute vec3 aA;
attribute vec3 aB;
attribute vec4 aW;       // عرض البداية، عرض النهاية، طول القوس عند البداية، عند النهاية
attribute vec4 aCol;     // rgb + سطوع
attribute vec4 aPulse;   // سرعة، دورة، طور، علم (0 عادي، 1 عقدة رانفييه)
uniform float uFade, uScale, uDim, uFocusR, uMinPx, uGlowSpread;
uniform vec3 uFocus;
varying vec4 vCol;
varying vec2 vUv;       // x: طول القوس، y: عبر الشريط (عدد أنصاف العرض)
varying vec4 vPulse;
varying float vWpx;
void main(){
  vec4 ca = projectionMatrix*modelViewMatrix*vec4(aA,1.);
  vec4 cb = projectionMatrix*modelViewMatrix*vec4(aB,1.);
  if (ca.w < 0.05 && cb.w < 0.05) { gl_Position = vec4(2.,2.,2.,1.); return; }
  float wa = max(ca.w, 0.05), wb = max(cb.w, 0.05);
  vec2 sa = ca.xy/wa*uRes*0.5;
  vec2 sb = cb.xy/wb*uRes*0.5;
  vec2 d = sb - sa;
  float len = length(d);
  vec2 dir = len > 1e-4 ? d/len : vec2(1.,0.);
  vec2 nrm = vec2(-dir.y, dir.x);
  float t = corner.x;
  float wWorld = mix(aW.x, aW.y, t);
  float dist = mix(wa, wb, t);
  float rawPx = wWorld*uScale*uPersp/dist;
  float wpx = max(rawPx, uMinPx);
  float G = uGlowSpread;
  vec2 p = mix(sa, sb, t) + dir*(t*2.-1.)*wpx*0.5 + nrm*corner.y*wpx*G;
  float w = mix(wa, wb, t);
  float z = mix(ca.z, cb.z, t);
  gl_Position = vec4(p/(uRes*0.5)*w, z, w);
  float nearF = smoothstep(uNear, uNear*3., dist);
  vec3 mid = mix(aA, aB, t);
  float dim = 1. - uDim*smoothstep(0., uFocusR, distance(mid,uFocus))*0.8;
  float thin = rawPx < uMinPx ? (rawPx/uMinPx) : 1.;
  vCol = vec4(aCol.rgb, aCol.a*uFade*nearF*dim*(0.35+0.65*thin));
  vUv = vec2(mix(aW.z, aW.w, t), corner.y*G);
  float code = aPulse.w;
  float ia = mod(floor(code/10.), 100.);
  float ib = floor(code/1000.);
  float libA = 1.;
  if (ia > 0.5) libA = uLibAlpha[int(ia - 0.5)];
  if (ib > 0.5) libA = min(libA, uLibAlpha[int(ib - 0.5)]);
  vCol.a *= libA;
  vPulse = vec4(aPulse.xyz, mod(code, 10.));
  vWpx = wpx;
}`;
export const RIBBON_FRAG = /* glsl */ `
${COMMON_UNIFORMS}
uniform float uPulseOn, uPulseSpeed, uPulseAmp, uTailLen, uHeadW;
uniform vec3 uPulseCol;
// رأس الشرارة الصريح (محور العصبون): طول قوس، أو -1 لا شي
uniform float uHead;
uniform float uTrailLen, uTrailAmp, uSparkAmp;
varying vec4 vCol;
varying vec2 vUv;
varying vec4 vPulse;
varying float vWpx;
void main(){
  float q = abs(vUv.y);
  float prof = exp(-q*q*1.9) + 0.22*exp(-q*1.15);
  float l = vUv.x;
  float inten = 1.;
  vec3 col = vCol.rgb;
  float pul = 0.;
  if (uPulseOn > 0.5 && vPulse.y > 0.) {
    float period = vPulse.y;
    float head = uTime*vPulse.x*uPulseSpeed + vPulse.z*period;
    float s = mod(l - head + period*0.5, period) - period*0.5;
    float tail = uTailLen;
    pul = s < 0. ? exp(s/tail) : exp(-s*s/(uHeadW*uHeadW));
    pul *= uPulseAmp;
  }
  float spark = 0.;
  float trail = 0.;
  if (uHead > -0.5) {
    float s = l - uHead;
    float headG = exp(-s*s/(uHeadW*uHeadW*0.35));
    float afterglow = s < 0. ? exp(s/uTrailLen) : 0.;
    spark = headG*uSparkAmp;
    trail = afterglow*uTrailAmp;
    if (vPulse.w > 0.5) { spark *= 1.9; trail *= 1.4; }
  }
  // وميض خفيف على طول الخيط (حياة)
  float live = 0.95 + 0.05*sin(l*0.7 - uTime*0.9 + vPulse.z*40.);
  float base = (inten*live + trail);
  vec3 pc = mix(col, uPulseCol, 0.5);
  vec3 hot = mix(col, pc, clamp(pul*0.8 + spark*0.9, 0., 1.));
  vec3 sc = mix(col, uPulseCol, 0.75);
  vec3 rgb = hot*(base*prof) + pc*pul*0.8*(exp(-q*q*3.2)*1.1 + 0.18*exp(-q*1.0)) + sc*spark*1.15*(exp(-q*q*3.2)*1.15 + 0.2*exp(-q*1.0));
  float a = vCol.a;
  gl_FragColor = vec4(rgb*a, 1.);
}`;

/** ═════════ لوحات (هالات، ضباب، أجسام العصبونات) ═════════ */
export const BILLBOARD_VERT = /* glsl */ `
${COMMON_UNIFORMS}
attribute vec2 corner;
attribute vec3 aPos;
attribute vec4 aCol;
attribute vec4 aInfo;   // حجم، طور، نوع، إضافي
uniform float uFade, uScale, uDim, uFocusR;
uniform vec3 uFocus;
varying vec4 vCol;
varying vec4 vInfo;
varying vec2 vUv;
varying float vPx;
void main(){
  vec4 mv = modelViewMatrix*vec4(aPos,1.);
  float dist = max(-mv.z, 0.01);
  float sizePx = aInfo.x*uScale*uPersp/dist;
  vec4 clip = projectionMatrix*mv;
  vec2 ndc = corner*sizePx/uRes;
  gl_Position = clip + vec4(ndc*clip.w, 0., 0.);
  float nearF = smoothstep(uNear, uNear*3., dist);
  float la = aInfo.w >= 100. ? uLibAlpha[int(floor(aInfo.w/100.+0.5))-1] : 1.;
  float dim = 1. - uDim*smoothstep(0., uFocusR, distance(aPos,uFocus))*0.8;
  vCol = vec4(aCol.rgb, aCol.a*uFade*nearF*dim*la);
  vInfo = aInfo;
  vUv = corner;
  vPx = sizePx;
}`;
export const BILLBOARD_FRAG = /* glsl */ `
${COMMON_UNIFORMS}
${VOLUME}
${NOISE}
uniform float uSmokeSpeed, uSmokeOn;
uniform vec3 uWinner, uRefused;
varying vec4 vCol;
varying vec4 vInfo;
varying vec2 vUv;
varying float vPx;
const float TAU = 6.28318530718;
float ringShape(float r, float R, float w){ return exp(-pow((r-R)/w, 2.)); }
void main(){
  vec2 uv = vUv;
  float r = length(uv);
  if (r > 1.) discard;
  float kind = vInfo.z;
  float ph = vInfo.y;
  float ex = floor(mod(vInfo.w, 100.) + 0.5);
  vec3 col = vCol.rgb;
  float I = 0.;
  vec3 rgb = col;
  if (kind < 0.5) {
    // هالة ناعمة
    I = exp(-r*r*4.2)*0.85 + exp(-r*2.4)*0.28;
  } else if (kind < 1.5) {
    // ضباب كوني يتحرك
    float t = uTime*0.022*uSmokeSpeed;
    vec2 p = uv*0.85 + vec2(ph*7.1, ph*3.7);
    float n1 = texture(uVol, vec3(p*0.55, t + ph)).r;
    float n2 = texture(uVol, vec3(p*1.1 + n1*0.7, t*1.4 + 0.3)).g;
    float c = smoothstep(0.30, 0.86, n1*0.62 + n2*0.5);
    I = c*pow(smoothstep(1., 0.05, r), 1.4)*0.9;
  } else if (kind < 2.5) {
    // جسم عصبون (مستوى العنقود): حالة بالشكل مش باللون بس
    float t = uTime*0.35*uSmokeSpeed;
    float n = texture(uVol, vec3(uv*0.9 + ph*11., t*0.25 + ph)).r;
    float body = exp(-r*r*(ex > 4.5 && ex < 5.5 ? 14. : 5.5));
    float core = exp(-r*r*34.)*1.2;
    float haze = smoothstep(0.35, 0.8, n)*exp(-r*r*3.)*0.55*uSmokeOn;
    float membrane = ringShape(r, 0.34, 0.07)*0.5;
    I = body*0.8 + core + haze + membrane*0.0;
    if (ex < 0.5) {
      // عادي
    } else if (ex < 1.5) {
      // رابح: ذهبي وأشعة
      rgb = mix(col, uWinner, 0.6);
      float ang = atan(uv.y, uv.x);
      float rays = pow(abs(cos(ang*3.)), 24.) * exp(-r*2.6) + pow(abs(cos(ang*3.+1.57)), 40.)*exp(-r*3.)*0.5;
      I += rays*0.9 + ringShape(r, 0.62, 0.05)*0.55;
    } else if (ex < 2.5) {
      // قيد التجربة: حلقة تنبض
      float pulse = 0.5 + 0.5*sin(uTime*2.2 + ph*20.);
      I += ringShape(r, 0.55 + 0.1*pulse, 0.055)*(0.5 + 0.5*pulse);
    } else if (ex < 3.5) {
      // جديد: لمعة
      float sp = 0.6 + 0.4*sin(uTime*5. + ph*30.);
      I += (exp(-abs(uv.x)*18.)*exp(-abs(uv.y)*2.5) + exp(-abs(uv.y)*18.)*exp(-abs(uv.x)*2.5))*sp*0.9;
    } else if (ex < 4.5) {
      // مخطّط: حلقة متقطعة وجسم باهت
      float ang = atan(uv.y, uv.x) + uTime*0.15;
      float dash = step(0.5, fract(ang/TAU*14.));
      I = I*0.35 + ringShape(r, 0.6, 0.045)*dash*0.9;
    } else if (ex < 5.5) {
      // متعب: حلقة جوفاء رمادية
      rgb = mix(col, vec3(0.62, 0.66, 0.74), 0.7);
      I = ringShape(r, 0.46, 0.06)*0.7 + I*0.18;
    } else {
      // مرفوض: أحمر مقطوع ومرتعش
      rgb = uRefused;
      float jit = step(0.82, hash12(vec2(floor(uTime*9.+ph*50.), ph*13.)));
      float slash = exp(-pow((uv.x + uv.y)*3.4, 2.))*step(abs(uv.x - uv.y), 0.95);
      I = I*0.6 + ringShape(r, 0.5, 0.05)*0.7 + slash*0.9 + jit*0.9*exp(-r*r*6.);
    }
    I *= smoothstep(1., 0.78, r);
  } else {
    // لمعة نجمية كبيرة
    I = (exp(-abs(uv.x)*9.)*exp(-abs(uv.y)*1.6) + exp(-abs(uv.y)*9.)*exp(-abs(uv.x)*1.6))*0.8 + exp(-r*r*10.)*0.7;
  }
  vec3 outc = mix(rgb, vec3(1.), clamp(I*0.28, 0., 0.6))*I;
  gl_FragColor = vec4(outc*vCol.a, 1.);
}`;

/** ═════════ جسم العصبون: حجم دخان داخل خلية (مستوى العصبون) ═════════ */
export const SOMA_VERT = /* glsl */ `
${COMMON_UNIFORMS}
attribute vec2 corner;
uniform vec3 uCenter;
uniform float uRadius, uFade, uScale;
varying vec2 vUv;
varying float vPx;
void main(){
  vec4 mv = modelViewMatrix*vec4(uCenter,1.);
  float dist = max(-mv.z, 0.01);
  float sizePx = uRadius*1.45*2.*uScale*uPersp/dist;
  vec4 clip = projectionMatrix*mv;
  gl_Position = clip + vec4(corner*sizePx*0.5/uRes*2.*clip.w, 0., 0.);
  vUv = corner;
  vPx = sizePx;
}`;
export const SOMA_FRAG = /* glsl */ `
${COMMON_UNIFORMS}
${VOLUME}
uniform mat3 uRot;          // من فضاء الشاشة إلى فضاء الخلية
uniform vec3 uColor;        // لون المكتبة
uniform vec3 uSpikeCol;
uniform float uFade, uSpike, uHillock, uIntegrate, uSmokeSpeed, uSmokeOn, uSteps, uSeed;
uniform vec3 uHillockPos;   // فضاء الخلية، وحدة نصف القطر
varying vec2 vUv;
varying float vPx;
float samp(vec3 p, float t){
  return texture(uVol, p*0.42 + vec3(0., t*0.6, t*0.35)).r;
}
void main(){
  float pr = 1./1.45;                       // نصف قطر الجسم بوحدات اللوحة
  vec2 xy = vUv/pr;
  float r2 = dot(xy, xy);
  if (r2 > 2.1) discard;
  // جسم مُفلطح قليلاً (بيضوي)
  vec3 sq = vec3(1., 0.92, 0.88);
  float rr = r2/(sq.x*sq.x);
  float h2 = 1. - rr;
  float flow = uTime*0.11*uSmokeSpeed*(1. + uIntegrate*1.6 + uSpike*1.2);
  vec3 acc = vec3(0.);
  float T = 1.;
  int N = int(uSteps);
  if (h2 > 0.) {
    float h = sqrt(h2);
    for (int i = 0; i < 40; i++) {
      if (i >= N) break;
      float f = (float(i) + 0.5)/float(N);
      float z = (f*2. - 1.)*h;
      vec3 pv = vec3(xy, z);
      vec3 p = (uRot*pv)/sq + vec3(uSeed*3.7);
      float len = length(pv);
      // سرعة التيار: دوامة بطيئة حول النواة
      float ang = flow*0.9 + len*1.8;
      float cs = cos(ang), sn = sin(ang);
      vec3 pr2 = vec3(p.x*cs - p.z*sn, p.y, p.x*sn + p.z*cs);
      float n1 = samp(pr2, flow);
      float n2 = samp(pr2*2.1 + 3.1, flow*1.3);
      float smoke = smoothstep(0.30, 0.72, n1*0.62 + n2*0.46)*uSmokeOn;
      float shell = smoothstep(0.84, 1.0, len);
      float dens = smoke*(1.3 - len*0.5) + shell*0.35;
      // نواة مضيئة + نويّة
      float nucl = exp(-len*len*13.)*(0.7 + 0.5*uIntegrate + 1.4*uSpike);
      vec3 nuc = vec3(0.34, 0.24, 0.3)*0.0;
      float nu = exp(-pow(length(pv - vec3(0.12, -0.08, 0.1)), 2.)*90.);
      // نقاط حويصلات تتحرك
      float ves = smoothstep(0.86, 0.97, samp(pr2*3.6 + 7., flow*1.8))*0.9;
      // وميض عند التلة المحورية
      float hil = exp(-pow(length(pv - uHillockPos), 2.)*7.)*uHillock;
      vec3 warm = mix(uColor, vec3(1., 0.62, 0.42), 0.55);
      vec3 tone = mix(uColor, warm, smoothstep(0.3, 0.85, n2));
      vec3 em = tone*(1.35*smoke*(1.2 - len*0.4) + 0.4*shell) + uColor*0.5*ves + mix(uColor, uSpikeCol, 0.6)*nucl*1.1
              + uSpikeCol*(nu*1.1 + hil*2.4) + nuc;
      em *= 0.5 + 0.5*(1. - len*0.35);
      float sd = 1./float(N)*2.*h;
      acc += T*em*sd*2.35;
      T *= exp(-dens*sd*3.6);
      if (T < 0.02) break;
    }
  }
  // توهّج خارجي ناعم للغشاء
  float rimGlow = exp(-pow(sqrt(r2) - 1.0, 2.)*70.)*0.32 + exp(-r2*1.1)*0.03;
  acc += uColor*rimGlow*(0.65 + 0.7*uSpike + 0.4*uIntegrate);
  acc *= uFade;
  float edge = smoothstep(2.1, 1.3, r2);
  gl_FragColor = vec4(acc*edge, 1.);
}`;

/** ═════════ الخلفية: ضباب كوني وشبكة خافتة ═════════ */
export const BG_VERT = /* glsl */ `
varying vec2 vNdc;
void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`;
export const BG_FRAG = /* glsl */ `
${NOISE}
uniform float uTime, uNebula, uBio, uAspect;
uniform vec3 uDeep, uNebA, uNebB, uBioA, uBioB;
uniform mat3 uViewRot;
uniform vec2 uTan;
uniform float uDepth;
varying vec2 vNdc;
void main(){
  vec3 dir = normalize(vec3(vNdc*uTan, -1.));
  dir = uViewRot*dir;
  vec3 p = dir*2.1 + vec3(0., 0., uTime*0.004) + vec3(uDepth*0.35);
  float f1 = fbm(p);
  float f2 = fbm(p*2.3 + 5.1);
  float web = 1. - abs(f2*2. - 1.);
  web = pow(web, 7.);
  float cloud = smoothstep(0.38, 0.78, f1);
  vec3 nA = mix(uNebA, uBioA, uBio);
  vec3 nB = mix(uNebB, uBioB, uBio);
  vec3 col = uDeep;
  col += mix(nA, nB, smoothstep(0.3, 0.8, fbm(p*0.7 + 9.))) * cloud * 0.085 * uNebula;
  col += mix(nB, nA, 0.5) * web * 0.05 * uNebula;
  float vig = 1. - 0.35*dot(vNdc, vNdc)*0.25;
  gl_FragColor = vec4(col*vig, 1.);
}`;
