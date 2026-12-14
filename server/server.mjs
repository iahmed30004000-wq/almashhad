// خادم «المشهد»: بيقدّم مجلد dist على المنفذ 3000 + /api/health، ومعه الدخول (إيميل وكلمة سر) لما القاعدة مضبوطة.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { createPool, migrate } from './db.mjs';
import { createAuth } from './auth.mjs';
import { createSettings } from './settings.mjs';
import { SCOPES, createTokens } from './tokens.mjs';
import { createLinks } from './links.mjs';
import { createVault } from './vault.mjs';
import { createGoogle } from './google.mjs';
import { createImporter } from './importer.mjs';
import { createAdSync } from './adsync.mjs';
import { createJobs } from './jobs.mjs';
import { createMcp } from './mcp.mjs';
import { createPieces } from './pieces.mjs';
import { createBank } from './bank.mjs';
import { createHubRead } from './hubread.mjs';
import { createHubMirror } from './hubmirror.mjs';
import { createReady } from './ready.mjs';
import { createNotify } from './notify.mjs';
import { createFeeder } from './feeder.mjs';
import { API_PREFIXES, principalOfSession, route } from './api.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(process.env.DIST_DIR ?? join(here, '..', 'dist'));
// تقني: منفذ افتراضي
const port = Number(process.env.PORT ?? 3000);
const startedAt = Date.now();
const loginDir = join(here, 'login');
const LOGIN_FILES = { '/login': ['login.html', 'text/html; charset=utf-8'], '/login.js': ['login.js', 'text/javascript; charset=utf-8'], '/login.css': ['login.css', 'text/css; charset=utf-8'] };
const JSON_HEAD = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const DRAIN_MS = 8000; // تقني: أقصى انتظار لاستيراد شغّال عند الإيقاف (مهلة الحاوية قبل القتل)
const MAX_BODY = 4096; // تقني: حد جسم الطلب بالبايت
const SETTINGS_TTL_MS = 2000; // تقني: كم بتنخزّن قراءة الإعدادات بالذاكرة (التغيير بيبطّلها فوراً بنفس العملية)
const FEED_CHECK_MS = 60_000; // تقني: كل قد إيش بنسأل الماكينة «حان وقتك؟» (الفاصل الفعلي إعداد feed.tickMinutes)
const SWEEP_MS = 60_000; // تقني: كل قد إيش بنكنس الشغلات العالقة
const PULL_CHECK_MS = 600_000; // تقني: كل قد إيش بنشوف إذا حان وقت السحب التلقائي من الميديا باير (القرار الفعلي بإعداد hub.pullHours)
const assetsRoot = join(root, 'assets') + sep;

let version = 'dev';
try {
  version = process.env.APP_VERSION && process.env.APP_VERSION !== 'dev' ? process.env.APP_VERSION : (JSON.parse(await readFile(join(here, '..', 'package.json'), 'utf8')).version ?? 'dev');
} catch {
  /* بدون package.json بالصورة؟ نكمل */
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self'", "media-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');

const SECURITY = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow',
};

function send(res, status, headers, body) {
  res.writeHead(status, { ...SECURITY, ...headers });
  res.end(body);
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1]; // آخر واحد: اللي شافه البروكسي نفسه
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        if (size - c.length <= limit) reject(Object.assign(new Error('big'), { status: 413 }));
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const isJson = (req) => /^application\/json\b/i.test(String(req.headers['content-type'] ?? ''));

/** طلب بكوكي: لو فيه Origin لازم يطابق العنوان (حماية إضافية فوق SameSite=Lax). */
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site']; // المتصفح بيحطّها وما بتتزوّر من صفحة: لو جاي من موقع ثاني نرفض
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}
const sameOriginJson = (req) => isJson(req) && sameOrigin(req);

/**
 * options.auth: مخرجات createAuth أو null (بدون دخول: تطوير وفحص المتصفح). options.pool: للـ health.
 * بدون auth الموقع مفتوح؛ وبالإنتاج loadConfig بيمنع هالحالة إلا بـ ALLOW_OPEN=1.
 */
export function createApp({ auth = null, pool = null, trustProxy = false, settings = null, tokens = null, links = null, vault = null, importer = null, adsync = null, google = null, jobs = null, mcp = null, feeder = null, pieces = null, bank = null, ready = null, hub = null, hubmirror = null } = {}) {
  let dbCache = { at: 0, v: 'off' };
  const dbState = async () => {
    if (!pool) return 'off';
    // تقني: مدة تخزين فحص الصحة بالميلي ثانية
    if (Date.now() - dbCache.at < 3000) return dbCache.v; // مخزّنة 3 ثواني: الصحة العلنية ما تضغط القاعدة
    try {
      await pool.query('SELECT 1');
      dbCache = { at: Date.now(), v: 'up' };
    } catch {
      dbCache = { at: Date.now(), v: 'down' };
    }
    return dbCache.v;
  };
  return createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url ?? '/', 'http://x');
      } catch {
        return send(res, 400, { 'content-type': 'text/plain; charset=utf-8' }, 'Bad Request');
      }
      const path = url.pathname;
      const head = req.method === 'HEAD';

      if (path === '/api/health') {
        if (req.method !== 'GET' && !head) return send(res, 405, { allow: 'GET, HEAD' }, 'Method Not Allowed');
        const db = await dbState();
        // وحدة: ميلي ثانية ← ثانية
        const body = JSON.stringify({ status: db === 'down' ? 'degraded' : 'ok', name: 'almashhad', version, uptime: Math.round((Date.now() - startedAt) / 1000), db });
        return send(res, db === 'down' ? 503 : 200, JSON_HEAD, head ? undefined : body);
      }

      let rel;
      try {
        rel = decodeURIComponent(path);
      } catch {
        return send(res, 400, { 'content-type': 'text/plain; charset=utf-8' }, 'Bad Request');
      }
      if (rel.endsWith('/')) rel += 'index.html';
      const file = normalize(join(root, rel));
      if (file !== root && !file.startsWith(root + sep)) return send(res, 403, {}, 'Forbidden');

      if (auth && path === '/api/login') {
        if (req.method !== 'POST') return send(res, 405, { allow: 'POST' }, 'Method Not Allowed');
        if (!sameOriginJson(req)) return send(res, 400, JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
        let data;
        try {
          data = JSON.parse(await readBody(req));
        } catch (e) {
          const big = e.status === 413;
          if (big) res.once('finish', () => req.destroy()); // ما بنكمّل نقرأ جسم كبير
          return send(res, big ? 413 : 400, big ? { ...JSON_HEAD, connection: 'close' } : JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
        }
        const r = await auth.login(data?.email, data?.password, clientIp(req, trustProxy));
        if (!r.ok) return send(res, r.status, { ...JSON_HEAD, ...(r.status === 429 ? { 'retry-after': '60' } : {}) }, JSON.stringify({ error: r.reason }));
        return send(res, 200, { ...JSON_HEAD, 'set-cookie': r.cookie }, JSON.stringify({ ok: true }));
      }
      if (auth && path === '/api/logout') {
        if (req.method !== 'POST') return send(res, 405, { allow: 'POST' }, 'Method Not Allowed');
        if (!sameOriginJson(req)) return send(res, 400, JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
        await auth.logout(req.headers.cookie);
        return send(res, 200, { ...JSON_HEAD, 'set-cookie': auth.clearCookie() }, JSON.stringify({ ok: true }));
      }

      // الإعدادات والأحداث والتوكنات: جلسة أحمد أو توكن نظام بصلاحية؛ بدون أي منهم 401
      if (auth && settings && tokens && API_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
        let principal = null;
        const authz = req.headers.authorization;
        if (authz) {
          try {
            principal = await tokens.verify(authz, clientIp(req, trustProxy));
          } catch (e) {
            if (e.status === 429) return send(res, 429, { ...JSON_HEAD, 'retry-after': '60' }, JSON.stringify({ error: 'throttled' }));
            throw e;
          }
        }
        else {
          const me = await auth.session(req.headers.cookie);
          if (me) principal = principalOfSession(me.email);
        }
        if (!principal) return send(res, 401, JSON_HEAD, JSON.stringify({ error: 'unauthorized' }));
        const writes = req.method !== 'GET' && req.method !== 'HEAD';
        // جلسة (كوكي) + كتابة: لازم نفس العنوان وJSON؛ التوكن بالترويسة ما بيحتاج (ما بيندسّ من صفحة ثانية)
        if (writes && principal.kind === 'session' && !sameOrigin(req)) return send(res, 400, JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
        if (writes && req.method !== 'DELETE' && !isJson(req)) return send(res, 400, JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
        try {
          const r = await route({
            method: req.method === 'HEAD' ? 'GET' : req.method,
            path,
            query: url.searchParams,
            principal,
            settings,
            tokens,
            pool,
            links,
            vault,
            importer,
            adsync,
            google,
            jobs,
            mcp,
            pieces,
            bank,
            ready,
            hub,
            hubmirror,
            feeder,
            body: async (limit) => {
              try {
                return JSON.parse(await readBody(req, limit));
              } catch (e) {
                throw Object.assign(new Error('bad_request'), { status: e.status === 413 ? 413 : 400, expose: true });
              }
            },
          });
          return send(res, r.status, JSON_HEAD, head ? undefined : JSON.stringify(r.body));
        } catch (e) {
          if (e.expose) return send(res, e.status, JSON_HEAD, JSON.stringify({ error: 'bad_request' }));
          throw e;
        }
      }

      if (req.method !== 'GET' && !head) return send(res, 405, { allow: 'GET, HEAD' }, 'Method Not Allowed');

      if (auth) {
        // صفحة الدخول وملفاتها: علنية
        const lf = LOGIN_FILES[path];
        if (lf) {
          if (path === '/login' && (await auth.session(req.headers.cookie))) return send(res, 302, { location: '/', 'cache-control': 'no-store' }, undefined);
          return send(res, 200, { 'content-type': lf[1], 'cache-control': 'no-cache' }, head ? undefined : await readFile(join(loginDir, lf[0])));
        }
        // أي شي ثاني لازم جلسة. الملفات المسمّاة بالهاش (assets) بيكفي توقيع الكوكي؛ الباقي بيتحقق من القاعدة.
        const isAsset = file.startsWith(assetsRoot);
        const me = await auth.session(req.headers.cookie, { fast: isAsset });
        if (path === '/api/me') {
          if (!me) return send(res, 401, JSON_HEAD, JSON.stringify({ error: 'unauthorized' }));
          return send(res, 200, JSON_HEAD, head ? undefined : JSON.stringify({ email: me.email }));
        }
        if (!me) {
          const wantsPage = path === '/' || path.endsWith('.html') || String(req.headers.accept ?? '').includes('text/html');
          if (wantsPage) return send(res, 302, { location: '/login', 'cache-control': 'no-store' }, undefined);
          return send(res, 401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, 'Unauthorized');
        }
      } else if (path === '/api/me') {
        return send(res, 200, JSON_HEAD, head ? undefined : JSON.stringify({ open: true }));
      }

      let st;
      try {
        st = await stat(file);
      } catch {
        return send(res, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not Found');
      }
      if (!st.isFile()) return send(res, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not Found');
      const hashed = /[\\/]assets[\\/]/.test(file);
      res.writeHead(200, {
        ...SECURITY,
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-length': st.size,
        'cache-control': auth ? (hashed ? 'private, max-age=31536000, immutable' : 'private, no-cache') : hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (head) return res.end();
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (err) {
      console.error('server error', err?.code ?? err?.message);
      if (!res.headersSent) send(res, 500, { 'content-type': 'text/plain; charset=utf-8' }, 'Server Error');
      else res.destroy();
    }
  });
}

/** يبني الخادم الكامل من البيئة: إعدادات ← قاعدة ← ترحيلات ← دخول. */
export async function startFromEnv(env = process.env) {
  const config = loadConfig(env);
  if (!config) {
    console.warn('almashhad: شغّال بدون دخول (تطوير/فحص). بالإنتاج هاد ممنوع.');
    return { server: createApp(), pool: null };
  }
  const pool = createPool(config.databaseUrl);
  const applied = await migrate(pool);
  if (applied.length) console.log('almashhad: ترحيلات جديدة:', applied.join(', '));
  const settings = createSettings({ pool, ttlMs: SETTINGS_TTL_MS });
  const auth = createAuth({ pool, config, settings });
  const tokens = createTokens({ pool });
  const links = createLinks({ pool });
  const holder = { google: null };
  const vault = createVault({ pool, secret: config.authSecret, onChange: (name) => name === 'google.serviceAccount' && holder.google?.invalidate() });
  const google = createGoogle({ vault });
  holder.google = google;
  const importer = createImporter({ pool, google, links });
  await importer.recover(); // تشغيلة انقطعت بإيقاف سابق ما لازم تحجز مصدرها
  const adsync = createAdSync({ pool, vault, settings });
  await adsync.recover();
  const types = JSON.parse(await readFile(join(here, 'jobtypes.json'), 'utf8'));
  const notify = createNotify({ vault, siteUrl: env.PUBLIC_URL ?? '' });
  const jobs = createJobs({ pool, settings, types, notify });
  const pieceTypes = JSON.parse(await readFile(join(here, 'piecetypes.json'), 'utf8'));
  for (const [name, t] of Object.entries(pieceTypes.types)) {
    if (!Array.isArray(t.sources) || !t.sources.length || !t.sources.every((s) => Object.hasOwn(pieceTypes.sources, s))) throw new Error(`piecetypes.json: مصدر مش معروف بالنوع ${name}`);
  }
  for (const [name, t] of Object.entries(types.types)) {
    if (t.produces !== undefined && !Object.hasOwn(pieceTypes.sources, t.produces)) throw new Error(`jobtypes.json: produces مش معروف بالنوع ${name}`);
  }
  const pieces = createPieces({ pool, jobs, types: pieceTypes });
  const bank = createBank({ pool, settings, jobs, types: pieceTypes });
  const readyTypes = JSON.parse(await readFile(join(here, 'readytypes.json'), 'utf8'));
  for (const [kind, list] of Object.entries(readyTypes.kinds)) {
    if (!['clip', 'hook', 'voice'].includes(kind) || !list.every((t) => Object.hasOwn(pieceTypes.types, t))) throw new Error(`readytypes.json: نوع قطعة مش معروف بـ${kind}`);
  }
  if (!Number.isInteger(readyTypes.pageSize) || readyTypes.pageSize < 1 || !Array.isArray(readyTypes.videoStates) || !readyTypes.videoStates.every((x) => typeof x === 'string') || !pieceTypes.video || typeof pieceTypes.video.prefix !== 'string' || !Number.isInteger(pieceTypes.video.digits)) throw new Error('readytypes.json: حجم الصفحة أو حالات الفيديو أو ترقيم الفيديو غلط');
  for (const [name, d] of Object.entries(readyTypes.doers)) {
    if (!Array.isArray(d.tokens) || !d.tokens.every((n) => typeof n === 'string' && n)) throw new Error(`readytypes.json: المنفّذ ${name} بدون أسماء مفاتيح`);
  }
  const ready = createReady({ pool, types: readyTypes, pieceTypes, settings });
  const hub = createHubRead({ vault, settings });
  const hubmirror = createHubMirror({ pool, hub, settings });
  const mcp = createMcp({ jobs, pieces, bank, version, roles: types.roles });
  for (const r of [...Object.values(types.roles), ...Object.values(types.extraKeys ?? {})]) {
    if (![r.scope, ...(r.key?.scopes ?? [])].filter(Boolean).every((s) => SCOPES.includes(s))) throw new Error(`jobtypes.json: صلاحية دور مش معروفة (${r.scope})`);
  }
  for (const [name, t] of Object.entries(types.types)) {
    for (const role of [t.role, t.fallbackRole].filter(Boolean)) {
      if (!Object.hasOwn(types.roles, role)) throw new Error(`jobtypes.json: النوع ${name} دوره مش معرّف (${role})`);
    }
  }
  let sweeping = false; // ما بنبدأ كنسة وفي وحدة شغّالة
  const sweeper = setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    jobs.sweep().catch((e) => console.error('sweep failed', e?.code ?? e?.message)).finally(() => {
      sweeping = false;
    });
  }, SWEEP_MS);
  sweeper.unref();
  let pullingNow = false; // سحبة تلقائية شغّالة: ما بنبدأ ثانية
  const puller = setInterval(() => {
    if (pullingNow) return;
    pullingNow = true;
    hubmirror.autoPull().catch((e) => console.error('hub pull failed', e?.code ?? e?.message)).finally(() => {
      pullingNow = false;
    });
  }, PULL_CHECK_MS);
  puller.unref();
  const feeder = createFeeder({ pool, settings, jobs, bank, notify, reasons: types.reasons });
  const feeding = setInterval(() => {
    feeder.auto().catch((e) => console.error('feed failed', e?.code ?? e?.message));
  }, FEED_CHECK_MS);
  feeding.unref();
  return { server: createApp({ auth, pool, trustProxy: config.trustProxy, settings, tokens, links, vault, importer, adsync, google, jobs, mcp, pieces, bank, ready, hub, hubmirror, feeder }), feeder, feeding, pool, auth, config, settings, tokens, links, vault, google, importer, adsync, jobs, mcp, pieces, ready, hub, hubmirror, sweeper, puller };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { server, pool, importer, adsync, hubmirror, feeder, feeding, sweeper, puller } = await startFromEnv();
    server.listen(port, '0.0.0.0', () => console.log(`almashhad: http://0.0.0.0:${port} (dist: ${root})`));
    const stop = () => server.close(async () => {
      if (sweeper) clearInterval(sweeper);
      if (puller) clearInterval(puller);
      if (feeding) clearInterval(feeding);
      await Promise.race([Promise.all([importer?.drain(), adsync?.drain(), hubmirror?.drain(), feeder?.drain()]), new Promise((r) => setTimeout(r, DRAIN_MS))]); // استيراد شغّال بالخلفية: ننتظره شوي قبل ما نسكّر القاعدة
      await (pool ? pool.end() : Promise.resolve()).catch(() => {});
      process.exit(0);
    });
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  } catch (e) {
    console.error('almashhad: ما قدرت أشغّل:', e.message);
    process.exit(1);
  }
}
