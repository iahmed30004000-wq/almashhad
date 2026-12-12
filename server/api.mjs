// واجهة الإعدادات والأحداث والتوكنات. مبدأ واحد: كل مسار بيطلب صلاحية (scope) والتوكن بدونها بيتم رفضه 403.
// الجلسة (أحمد) عندها كل الصلاحيات؛ إدارة التوكنات للجلسة بس (توكن ما بيقدر يصنع توكن).
import { SCOPES } from './tokens.mjs';
import { listEvents } from './events.mjs';
import { ENTITIES } from './importer.mjs';

const DEFAULT_LIMIT = 50; // تقني: عدد الأحداث الافتراضي بالرد
const MAX_LIMIT = 200; // تقني: أقصى عدد بالرد

export const API_PREFIXES = ['/api/settings', '/api/events', '/api/tokens', '/api/products', '/api/accounts', '/api/links', '/api/vault', '/api/import', '/api/sync', '/api/connect'];
export const principalOfSession = (email) => ({ kind: 'session', name: email, scopes: SCOPES });

const fail = (status, error) => ({ status, body: { error } });

/** يرجّع { status, body }. body(): يقرا JSON الطلب (بيرمي لو غلط). principal: من الجلسة أو التوكن. */
export async function route({ method, path, query, principal, body, settings, tokens, pool, links, vault, importer, adsync, google }) {
  const need = (scope) => principal.scopes.includes(scope);
  const sessionOnly = principal.kind === 'session';
  // (sessionOnly = الطالب هو جلسة أحمد)

  if (path === '/api/settings' && method === 'GET') {
    if (!need('settings:read')) return fail(403, 'forbidden');
    return { status: 200, body: { settings: await settings.all() } };
  }
  const sm = /^\/api\/settings\/([a-zA-Z0-9.]+)$/.exec(path);
  if (sm && method === 'PUT') {
    if (!need('settings:write')) return fail(403, 'forbidden');
    if (settings.def(sm[1])?.sessionOnly && !sessionOnly) return fail(403, 'forbidden'); // إعدادات الأمان: جلسة أحمد بس
    const data = await body();
    try {
      await settings.set(sm[1], data?.value, principal.name);
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
    return { status: 200, body: { ok: true } };
  }
  if (path === '/api/events' && method === 'GET') {
    if (!need('events:read')) return fail(403, 'forbidden');
    const n = Number.parseInt(query.get('limit') ?? '', 10);
    const limit = Number.isFinite(n) ? Math.min(Math.max(n, 1), MAX_LIMIT) : DEFAULT_LIMIT;
    const evs = await listEvents(pool, limit);
    // توكن ما بيشوف إيميل أحمد ولا أسماء مصادر الاستيراد: بس اسم توكن أو «owner»
    return { status: 200, body: { events: sessionOnly ? evs : evs.map((e) => ({ ...e, actor: String(e.actor).startsWith('token:') ? e.actor : 'owner' })) } };
  }
  if (path === '/api/tokens') {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (method === 'GET') return { status: 200, body: { tokens: await tokens.list(), scopes: SCOPES } };
    if (method === 'POST') {
      const data = await body();
      try {
        return { status: 201, body: await tokens.create({ name: data?.name, scopes: data?.scopes }, principal.name) };
      } catch (e) {
        if (e.status) return fail(e.status, e.message);
        throw e;
      }
    }
  }
  const tm = /^\/api\/tokens\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(path);
  if (tm && method === 'DELETE') {
    if (!sessionOnly) return fail(403, 'forbidden');
    try {
      await tokens.revoke(tm[1], principal.name);
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
    return { status: 200, body: { ok: true } };
  }

  // ---- المرحلة 5: المنتجات، الحسابات الخارجية («صفحاتي» والمصادر الممنوعة)، الروابط
  if (links && path === '/api/products') {
    if (method === 'GET') return need('catalog:read') ? { status: 200, body: { products: await links.listProducts() } } : fail(403, 'forbidden');
    if (method === 'POST') return need('catalog:write') ? links.saveProduct((await body()) ?? {}, principal.name) : fail(403, 'forbidden');
  }
  if (links && path === '/api/accounts') {
    if (method === 'GET') return need('catalog:read') ? { status: 200, body: { accounts: await links.listAccounts({ own: query.get('own') === '1' }) } } : fail(403, 'forbidden');
    // «صفحاتي» والمصادر الممنوعة بتحدّد شو بينرفض: التعديل لجلسة أحمد بس (توكن ما بيقدر يشيل صفحة من القائمة)
    if (method === 'POST') return sessionOnly && need('catalog:write') ? links.saveAccount((await body()) ?? {}, principal.name) : fail(403, 'forbidden');
  }
  if (links && path === '/api/links') {
    if (method === 'GET') {
      if (!need('links:read')) return fail(403, 'forbidden');
      const n = Number.parseInt(query.get('limit') ?? '', 10);
      return { status: 200, body: { links: await links.listLinks(n, { session: sessionOnly }) } };
    }
    if (method === 'POST') {
      if (!need('links:write')) return fail(403, 'forbidden');
      const data = (await body()) ?? {};
      if (typeof data.url !== 'string') return fail(422, 'bad_url');
      return links.addLink({ url: data.url, productCode: typeof data.productCode === 'string' ? data.productCode : undefined, account: typeof data.account === 'string' ? data.account : undefined }, principal.name, { session: sessionOnly, detail: sessionOnly || need('catalog:read') });
    }
  }
  // الخزنة والاستيراد: جلسة أحمد بس (المفاتيح وفتح ملفاته ما بتنعطى لتوكن). القراءة الخفيفة (العدّادات) بصلاحية catalog:read.
  if (vault && path === '/api/vault') {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (method === 'GET') return { status: 200, body: { keys: await vault.list() } };
  }
  const vm = /^\/api\/vault\/([a-zA-Z0-9.]+)$/.exec(path);
  if (vault && vm) {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (method === 'PUT') return vault.set(vm[1], ((await body()) ?? {}).value, principal.name);
    if (method === 'DELETE') return vault.remove(vm[1], principal.name);
  }
  if (importer && path === '/api/import/counts' && method === 'GET') return need('catalog:read') ? { status: 200, body: await importer.counts() } : fail(403, 'forbidden');
  if (importer && path.startsWith('/api/import/')) {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (path === '/api/import/sources' && method === 'GET') return { status: 200, body: { sources: await importer.listSources(), entities: Object.fromEntries(Object.entries(ENTITIES).map(([k, v]) => [k, Object.keys(v.fields)])) } };
    if (path === '/api/import/runs' && method === 'GET') return { status: 200, body: { runs: await importer.runs(query.get('source') || null, Number.parseInt(query.get('limit') ?? '', 10)) } };
    const sm2 = /^\/api\/import\/sources\/([a-z0-9-]+)(?:\/(preview|run))?$/.exec(path);
    if (sm2 && !sm2[2] && method === 'PUT') return importer.saveSource({ ...((await body()) ?? {}), id: sm2[1] }, principal.name);
    if (sm2?.[2] === 'preview' && method === 'POST') return importer.preview(sm2[1]);
    if (sm2?.[2] === 'run' && method === 'POST') return importer.run(sm2[1], principal.name, { wait: false });
    const rm = /^\/api\/import\/runs\/([0-9a-f-]{36})\/refusals$/.exec(path);
    if (rm && method === 'GET') {
      const r = await importer.refusals(rm[1], Number.parseInt(query.get('limit') ?? '', 10));
      return { status: 200, body: { refusals: r.rows, total: r.total } };
    }
  }
  if (google && path === '/api/connect/check' && method === 'POST') {
    if (!sessionOnly) return fail(403, 'forbidden');
    try {
      return { status: 200, body: await google.check() };
    } catch (e) {
      return fail(e?.code === 'google_key_missing' || e?.code === 'google_key_unreadable' ? 409 : 502, typeof e?.code === 'string' && /^[a-z_]+$/.test(e.code) ? e.code : 'google_error');
    }
  }
  if (adsync && path.startsWith('/api/sync/')) {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (path === '/api/sync/run' && method === 'POST') {
      const d = ((await body()) ?? {}).days;
      return adsync.run(principal.name, { days: d ?? undefined }); // القيمة الغلط بترجع 400 من adsync
    }
    if (path === '/api/sync/runs' && method === 'GET') return { status: 200, body: { runs: await adsync.runs(Number.parseInt(query.get('limit') ?? '', 10)), ...(query.get('counts') === '0' ? {} : { counts: await adsync.counts() }) } };
    if (path === '/api/sync/codes' && method === 'GET') return { status: 200, body: { codes: await adsync.codeStats() } };
    if (path === '/api/sync/unlinked' && method === 'GET') return { status: 200, body: { ads: await adsync.unlinked(Number.parseInt(query.get('limit') ?? '', 10)) } };
    const rr = /^\/api\/sync\/runs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/refusals$/.exec(path);
    if (rr && method === 'GET') return { status: 200, body: { refusals: await adsync.refusals(rr[1]) } };
    const vr = /^\/api\/sync\/video\/([A-Za-z0-9._-]{1,60})$/.exec(path);
    if (vr && method === 'GET') {
      const t = await adsync.videoTotals(vr[1]);
      return t ? { status: 200, body: t } : fail(404, 'not_found');
    }
  }
  return fail(405, 'method_not_allowed');
}
