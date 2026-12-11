// مختزِل الرابط: أي شكل لنفس الفيديو بيرجع لنفس (المنصة، المعرّف). دالة صافية بدون شبكة؛ الروابط القصيرة بترجع needsResolve
// وبيحلّها resolveShort (الشبكة الوحيدة بهالمرحلة، وبقائمة مضيفين مسموحة بس).
const MAX_URL = 2048; // تقني: أقصى طول لعنوان
// لمواقع عامة بنشيل بس اللي واضح إنه تتبّع (ما بنشيل t وs وref… لأنها ممكن تكون هوية الصفحة)
const TRACKING = /^(utm_[a-z0-9_]*|mc_[a-z]+|fbclid|igshid|igsh|gclid|gbraid|wbraid|mibextid|msclkid|yclid)$/i;

export const PLATFORMS = ['youtube', 'tiktok', 'instagram', 'facebook', 'x', 'snapchat', 'web'];

const PLATFORM_ROOTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'tiktok.com', 'instagram.com', 'instagr.am', 'facebook.com', 'fb.com', 'fb.watch', 'fb.me', 'x.com', 'twitter.com', 'snapchat.com', 't.co'];
/** أي نطاق فرعي لمنصة معروفة (www, m, mbasic, www.m …) بيرجع لنطاق المنصة: ما في طريق يهرب لـ«web» ويكسر القفل. */
const ROOT = (host) => PLATFORM_ROOTS.find((d) => host === d || host.endsWith(`.${d}`)) ?? host;

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const IG_CODE = /^[A-Za-z0-9_-]{8,40}$/; // تقني: شكل رمز إنستغرام (الحقيقي 11 أو 28)
const DIGITS = /^\d{5,30}$/; // تقني: معرّفات رقمية (تيك توك، فيسبوك، X)
const HANDLE = /^[A-Za-z0-9._-]{1,100}$/; // تقني: أقصى طول لاسم حساب

const FB_RESERVED = new Set(['watch', 'groups', 'people', 'reel', 'share', 'pages', 'events', 'video.php', 'photo', 'photos', 'stories', 'gaming', 'marketplace']);
const SHORT_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com', 'fb.watch', 'fb.me', 't.co', 'instagr.am']);
/** مضيفو المنصات المسموح نتبع التحويلات بينها (حماية SSRF): ما بنروح لأي مكان ثاني. */
export const FOLLOW_HOSTS = ['youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'instagr.am', 'facebook.com', 'fb.watch', 'fb.me', 'x.com', 'twitter.com', 't.co', 'snapchat.com'];
export const hostAllowed = (host) => FOLLOW_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));

function cleanHandle(h) {
  const x = String(h ?? '').replace(/^@/, '');
  return HANDLE.test(x) ? x.toLowerCase() : null;
}

/** عنوان عام بدون معرّف: حروف صغيرة للمضيف، بدون تتبّع ولا شظية ولا شرطة أخيرة، ووسائط مرتبة. */
function normalizeGeneric(u) {
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = new URLSearchParams(params).toString();
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const frag = /^#[/!]/.test(u.hash) ? u.hash : ''; // مسارات التطبيقات أحادية الصفحة (#/video/1) هوية، مش زينة
  // http وhttps ونفس الموقع بدون www هنّ نفس الصفحة
  return `https://${u.host.toLowerCase().replace(/^www\./, '')}${path}${qs ? `?${qs}` : ''}${frag}`;
}

function parse(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > MAX_URL || /\s/.test(s)) return null;
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.username = '';
  u.password = '';
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  // عناوين IP وlocalhost والأسماء بدون نقطة: مرفوضة (ما إلها فيديو، وما بنقرب منها)
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
  return { u, host };
}

/**
 * raw → { platform, id, canonical, handle? } | { needsResolve: true, url } | { error: 'bad_url' }
 * handle: صاحب الحساب إذا ظهر بالعنوان (للتحقق من «صفحاتي» والمصادر الممنوعة).
 */
export function reduceUrl(raw) {
  try {
    return reduceInner(raw);
  } catch {
    return { error: 'bad_url' }; // ترميز % مكسور وأمثاله: رفض عادي، مش خطأ خادم
  }
}

function reduceInner(raw) {
  const p = parse(raw);
  if (!p) return { error: 'bad_url' };
  const { u, host } = p;
  const root = ROOT(host);
  const segs = u.pathname.split('/').filter(Boolean).map((x) => decodeURIComponent(x));
  const q = (k) => u.searchParams.get(k);

  if (SHORT_HOSTS.has(host) || (root === 'tiktok.com' && segs[0] === 't') || (root === 'facebook.com' && segs[0] === 'share') || (root === 'instagram.com' && segs[0] === 'share') || (root === 'snapchat.com' && segs[0] === 't')) {
    if (root === 'instagr.am' && segs.length >= 2) return reduceUrl(`https://www.instagram.com/${segs.join('/')}`);
    return { needsResolve: true, url: u.toString() };
  }

  if (root === 'youtu.be' || root === 'youtube.com' || root === 'youtube-nocookie.com') {
    let id = null;
    if (root === 'youtu.be') id = segs[0];
    else if (segs[0] === 'watch') id = q('v');
    else if (['shorts', 'embed', 'live', 'v', 'e'].includes(segs[0])) id = segs[1];
    if (id && YT_ID.test(id)) return { platform: 'youtube', id, canonical: `https://www.youtube.com/watch?v=${id}`, handle: segs[0]?.startsWith('@') ? cleanHandle(segs[0]) : null };
    return { error: 'bad_url' };
  }

  if (root === 'tiktok.com') {
    let id = null;
    let handle = null;
    if (segs[0]?.startsWith('@') && segs[1] === 'video') [handle, id] = [cleanHandle(segs[0]), segs[2]];
    else if (segs[0]?.startsWith('@') && segs[1] === 'photo') [handle, id] = [cleanHandle(segs[0]), segs[2]];
    else if (segs[0] === 'video') id = segs[1]; // الشكل المختزل نفسه: لصقه ثانية بيرجع نفس المعرّف
    else if (segs[0] === 'v') id = (segs[1] ?? '').replace(/\.html$/, '');
    else if (segs[0] === 'embed') id = segs[2] ?? segs[1];
    if (id && DIGITS.test(id)) return { platform: 'tiktok', id, canonical: `https://www.tiktok.com/video/${id}`, handle };
    return { error: 'bad_url' };
  }

  if (root === 'instagram.com') {
    // الرمز بعد reel/p/tv مباشرة، أو بعد اسم الحساب (user/reel/CODE). reels/audio/… مش فيديو
    const k = ['reel', 'reels', 'p', 'tv'].includes(segs[0]) ? 0 : ['reel', 'reels', 'p', 'tv'].includes(segs[1]) ? 1 : -1;
    const code = k >= 0 && segs[k + 1] !== 'audio' ? segs[k + 1] : null;
    if (code && IG_CODE.test(code)) return { platform: 'instagram', id: code, canonical: `https://www.instagram.com/reel/${code}/`, handle: k === 1 ? cleanHandle(segs[0]) : null };
    return { error: 'bad_url' };
  }

  if (root === 'facebook.com' || root === 'fb.com') {
    let id = null;
    let handle = null;
    if (segs[0] === 'watch' && q('v')) id = q('v');
    else if (segs[0] === 'video.php') id = q('v');
    else if (segs[0] === 'reel') id = segs[1];
    else {
      const k = segs.indexOf('videos');
      if (k >= 1) {
        id = segs[segs.length - 1];
        handle = k === 1 && !FB_RESERVED.has(segs[0]) ? cleanHandle(segs[0]) : null;
      }
    }
    if (id && DIGITS.test(id)) return { platform: 'facebook', id, canonical: `https://www.facebook.com/watch/?v=${id}`, handle };
    return { error: 'bad_url' };
  }

  if (root === 'x.com' || root === 'twitter.com') {
    const k = segs.indexOf('status');
    const id = k >= 0 ? segs[k + 1] : null;
    if (id && DIGITS.test(id)) return { platform: 'x', id, canonical: `https://x.com/i/status/${id}`, handle: k === 1 && segs[0] !== 'i' ? cleanHandle(segs[0]) : null };
    return { error: 'bad_url' };
  }

  if (root === 'snapchat.com') {
    const k = segs.indexOf('spotlight');
    const id = k >= 0 ? segs[k + 1] : null;
    if (id && /^[A-Za-z0-9_-]{8,80}$/.test(id)) return { platform: 'snapchat', id, canonical: `https://www.snapchat.com/spotlight/${id}`, handle: null };
    return { error: 'bad_url' };
  }

  // أي موقع ثاني: بدون معرّف، العنوان المنظَّف هو الهوية
  return { platform: 'web', id: null, canonical: normalizeGeneric(u), handle: null };
}

const MAX_HOPS = 5; // تقني: أقصى عدد تحويلات نتبعها
const RESOLVE_TIMEOUT_MS = 5000; // تقني: مهلة كل طلب تحويل
const RESOLVE_TOTAL_MS = 8000; // تقني: مهلة كلية لحل رابط مختصر (كل القفزات)

/**
 * يحلّ الرابط القصير بتتبّع التحويلات يدوياً: كل قفزة لازم تكون على مضيف منصة مسموح، وبدون قراءة جسم الرد.
 * fetchImpl بيتحقن بالاختبار. بيرجّع نتيجة reduceUrl أو { error: 'unresolved' }.
 */
export async function resolveShort(url, fetchImpl = fetch) {
  let current = url;
  const deadline = AbortSignal.timeout(RESOLVE_TOTAL_MS); // مهلة كلية للسلسلة كلها، مش لكل قفزة بس
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (deadline.aborted) return { error: 'unresolved' };
    const p = parse(current);
    if (!p || !hostAllowed(p.host) || p.u.port !== '') return { error: 'unresolved' }; // المنفذ الافتراضي بس
    const r = reduceUrl(current);
    if (!r.needsResolve) return r;
    let res;
    try {
      res = await fetchImpl(current, { method: 'GET', redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; almashhad-link-check)' }, signal: AbortSignal.any([deadline, AbortSignal.timeout(RESOLVE_TIMEOUT_MS)]) });
      res.body?.cancel?.().catch(() => {});
    } catch {
      return { error: 'unresolved' };
    }
    const loc = res.headers?.get?.('location');
    // تقني: نطاق أكواد التحويل HTTP (3xx)
    if (!loc || res.status < 300 || res.status > 399) return { error: 'unresolved' };
    try {
      current = new URL(loc, current).toString();
    } catch {
      return { error: 'unresolved' };
    }
  }
  return { error: 'unresolved' };
}
