// خادم ثابت صغير: بيقدّم مجلد dist على المنفذ 3000 + /api/health. بلا اعتماديات.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(process.env.DIST_DIR ?? join(here, '..', 'dist'));
const port = Number(process.env.PORT ?? 3000);
const startedAt = Date.now();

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

export function createApp() {
  return createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url ?? '/', 'http://x');
      } catch {
        return send(res, 400, { 'content-type': 'text/plain; charset=utf-8' }, 'Bad Request');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { allow: 'GET, HEAD' }, 'Method Not Allowed');
      if (url.pathname === '/api/health') {
        const body = JSON.stringify({ status: 'ok', name: 'almashhad', version, uptime: Math.round((Date.now() - startedAt) / 1000) });
        return send(res, 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, req.method === 'HEAD' ? undefined : body);
      }
      let rel;
      try {
        rel = decodeURIComponent(url.pathname);
      } catch {
        return send(res, 400, { 'content-type': 'text/plain; charset=utf-8' }, 'Bad Request');
      }
      if (rel.endsWith('/')) rel += 'index.html';
      const file = normalize(join(root, rel));
      if (file !== root && !file.startsWith(root + sep)) return send(res, 403, {}, 'Forbidden');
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
        'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(file);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch (err) {
      console.error('server error', err);
      send(res, 500, { 'content-type': 'text/plain; charset=utf-8' }, 'Server Error');
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createApp().listen(port, '0.0.0.0', () => console.log(`almashhad: http://0.0.0.0:${port} (dist: ${root})`));
}
