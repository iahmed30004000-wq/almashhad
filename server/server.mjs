// خادم «المشهد»: بيقدّم مجلد dist على المنفذ 3000 + /api/health، ومعه الدخول (إيميل وكلمة سر) لما القاعدة مضبوطة.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { createPool, migrate } from './db.mjs';
import { createAuth } from './auth.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(process.env.DIST_DIR ?? join(here, '..', 'dist'));
const port = Number(process.env.PORT ?? 3000);
const startedAt = Date.now();
const loginDir = join(here, 'login');
const LOGIN_FILES = { '/login': ['login.html', 'text/html; charset=utf-8'], '/login.js': ['login.js', 'text/javascript; charset=utf-8'], '/login.css': ['login.css', 'text/css; charset=utf-8'] };
const JSON_HEAD = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const MAX_BODY = 4096;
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        if (size - c.length <= MAX_BODY) reject(Object.assign(new Error('big'), { status: 413 }));
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** طلب كتابة لازم يكون JSON ومن نفس العنوان (حماية إضافية فوق SameSite=Lax). */
function sameOriginJson(req) {
  if (!/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * options.auth: مخرجات createAuth أو null (بدون دخول: تطوير وفحص المتصفح). options.pool: للـ health.
 * بدون auth الموقع مفتوح؛ وبالإنتاج loadConfig بيمنع هالحالة إلا بـ ALLOW_OPEN=1.
 */
export function createApp({ auth = null, pool = null, trustProxy = false } = {}) {
  let dbCache = { at: 0, v: 'off' };
  const dbState = async () => {
    if (!pool) return 'off';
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
  const auth = createAuth({ pool, config });
  return { server: createApp({ auth, pool, trustProxy: config.trustProxy }), pool, auth, config };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { server, pool } = await startFromEnv();
    server.listen(port, '0.0.0.0', () => console.log(`almashhad: http://0.0.0.0:${port} (dist: ${root})`));
    const stop = () => server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  } catch (e) {
    console.error('almashhad: ما قدرت أشغّل:', e.message);
    process.exit(1);
  }
}
