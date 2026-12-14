// واجهة الإعدادات والأحداث والتوكنات. مبدأ واحد: كل مسار بيطلب صلاحية (scope) والتوكن بدونها بيتم رفضه 403.
// الجلسة (أحمد) عندها كل الصلاحيات؛ إدارة التوكنات للجلسة بس (توكن ما بيقدر يصنع توكن).
import { SCOPES } from './tokens.mjs';
import { listEvents } from './events.mjs';
import { ENTITIES } from './importer.mjs';
import { rolesOf } from './jobs.mjs';

const DEFAULT_LIMIT = 50; // تقني: عدد الأحداث الافتراضي بالرد
const MAX_LIMIT = 200; // تقني: أقصى عدد بالرد

const sameScopes = (a, b) => Array.isArray(a) && a.length === b.length && b.every((x) => a.includes(x));
export const API_PREFIXES = ['/api/settings', '/api/events', '/api/tokens', '/api/products', '/api/accounts', '/api/links', '/api/vault', '/api/import', '/api/sync', '/api/connect', '/api/jobs', '/api/feed', '/api/mcp', '/api/pieces', '/api/v1/mashhad', '/api/hub'];
export const principalOfSession = (email) => ({ kind: 'session', name: email, scopes: SCOPES });

const fail = (status, error) => ({ status, body: { error } });

/** يرجّع { status, body }. body(): يقرا JSON الطلب (بيرمي لو غلط). principal: من الجلسة أو التوكن. */
const PULL_WAIT_MS = 25000; // تقني: كم ننتظر سحبة «اسحب هلق» قبل ما نرد «لسا شغّالة» (أقل من مهلة الشاشة)
const MCP_BODY = 40960; // تقني: حد جسم طلب MCP بالبايت (نص سيناريو 6000 حرف عربي، حتى 6 بايت للحرف لو انهرب)؛ باقي الطلبات 4096

export async function route({ method, path, query, principal, body, settings, tokens, pool, links, vault, importer, adsync, google, jobs, mcp, pieces, bank, ready, hub, hubmirror, feeder }) {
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

  // ---- لوحة الشغل: المنفّذ (توكن بصلاحية دوره) بياخد وبيسجّل، Claude بيحط (jobs:put)، أحمد (جلسة) بيدير. غير هيك 403.
  if (mcp && path === '/api/mcp') {
    if (method !== 'POST') return fail(405, 'method_not_allowed'); // بدون SSE: GET مش مدعوم
    // جلسة أحمد بتقدر تعمل اللي بيعمله مفتاح Claude أو هيرمز (التكافؤ): الدور بيتحدّد صراحة (role) لأن الجلسة بتحمل صلاحية الدورين، والفاعل المسجّل هو الجلسة
    let msg;
    try {
      msg = await body(MCP_BODY);
    } catch (e) {
      return mcp.parseError(e.status === 413); // JSON-RPC بكل الحالات
    }
    return mcp.handle(msg, principal);
  }
  // مرآة الميديا باير بقاعدتنا: البلدان (بيانات)، سحبة هلق، وبنك الفيديو بنتيجة كل بلد. جلسة أحمد بس؛ الحكم للعرض بس.
  if (hubmirror && (path === '/api/hub/countries' || path === '/api/hub/pull' || path === '/api/hub/bank')) {
    if (principal.kind !== 'session') return fail(403, 'forbidden');
    const wants = path === '/api/hub/countries' ? ['GET', 'PUT'] : path === '/api/hub/pull' ? ['POST'] : ['GET'];
    if (!wants.includes(method)) return fail(405, 'method_not_allowed');
    try {
      if (path === '/api/hub/pull') {
        // السحبة ممكن تطوّل (صفحات كتير لكل بلد): لو ما خلصت بالمهلة نرد «لسا شغّالة» وهي بتكمّل بالخلفية، والشاشة بتقرا «آخر سحبة»
        const run = hubmirror.pull();
        const slow = Symbol('slow');
        const r = await Promise.race([run, new Promise((res) => setTimeout(res, PULL_WAIT_MS, slow))]);
        if (r === slow) {
          run.catch(() => {});
          return { status: 200, body: { linked: true, running: true, doors: [] } };
        }
        return { status: 200, body: r };
      }
      if (path === '/api/hub/countries') {
        if (method === 'GET') return { status: 200, body: { countries: await hubmirror.countries() } };
        const b = await body(1024 * 8); // تقني: 12 بلد باسمهم بالكتير
        return { status: 200, body: { countries: await hubmirror.setCountries(b?.countries) } };
      }
      const q = Object.fromEntries(query.entries());
      if ([...query.keys()].length !== Object.keys(q).length) return fail(400, 'bad_request');
      if (Object.keys(q).some((k) => !['country', 'product', 'limit', 'cursor'].includes(k))) return fail(400, 'bad_request');
      return { status: 200, body: await hubmirror.bank(q) };
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
  }
  // قراءة بنك الفيديو ونتائج التيست من الميديا باير (hub-read.v1): جلسة أحمد بس، قراءة بس. الحكم للعرض بس.
  if (hub && (path === '/api/hub/status' || path === '/api/hub/videos' || path === '/api/hub/test-results')) {
    if (method !== 'GET') return fail(405, 'method_not_allowed');
    if (principal.kind !== 'session') return fail(403, 'forbidden');
    try {
      if (path === '/api/hub/status') return { status: 200, body: await hub.status() };
      const q = Object.fromEntries(query.entries());
      if ([...query.keys()].length !== Object.keys(q).length) return fail(400, 'bad_request'); // باراميتر مكرر
      return { status: 200, body: await (path === '/api/hub/videos' ? hub.videos(q) : hub.testResults(q)) };
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
  }
  // باب «جاهز» للميديا باير (mashhad-ready.v1): مفتاح بترويسة Authorization بصلاحية ready:read بس. جلسة أحمد (كوكي) ما بتفتحه: المفتاح هو الباب، ومطفي لحد ما أحمد يعمل مفتاح.
  if (ready && path === '/api/v1/mashhad/ready') {
    if (method !== 'GET') return fail(405, 'method_not_allowed');
    if (principal.kind !== 'token' || !principal.scopes.includes('ready:read')) return fail(403, 'forbidden');
    const extra = [...query.keys()].find((k) => !['doer', 'since', 'cursor'].includes(k));
    if (extra !== undefined || query.getAll('doer').length > 1 || query.getAll('since').length > 1 || query.getAll('cursor').length > 1) return fail(400, 'bad_request');
    try {
      await ready.throttle(principal.name);
      return { status: 200, body: await ready.read({ doer: query.get('doer'), since: query.get('since'), cursor: query.get('cursor') }) };
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
  }
  if (pieces && (path === '/api/pieces' || path.startsWith('/api/pieces/'))) {
    const sessionOnly = principal.kind === 'session';
    const canRead = principal.scopes.includes('pieces:read') || principal.scopes.includes('jobs:put');
    const run = async (fn) => {
      try {
        return { status: 200, body: await fn() };
      } catch (e) {
        if (e.status) return fail(e.status, e.message);
        throw e;
      }
    };
    if (path === '/api/pieces' && method === 'GET') {
      if (!canRead) return fail(403, 'forbidden');
      const n = Number.parseInt(query.get('limit') ?? '', 10);
      return run(async () => ({ pieces: await pieces.list({ product: query.get('product') ?? undefined, type: query.get('type') ?? undefined, source: query.get('source') ?? undefined, state: query.get('state') ?? undefined, limit: Number.isFinite(n) ? n : undefined }), types: pieces.types(), sources: pieces.sources() }));
    }
    if (path === '/api/pieces/gap' && method === 'GET') return canRead && bank ? run(async () => bank.gap(query.get('product') ?? undefined, { names: principal.scopes.includes('catalog:read'), settings: principal.scopes.includes('settings:read') })) : fail(403, 'forbidden');
    if (path === '/api/pieces/queue-flow' && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden'); // رصيد فلو: أحمد بس
      const b = await body();
      return run(() => bank.queueFlow({ product: b?.product, expectClips: b?.expectClips }, principal.name));
    }
    // المجمّع: التركيبات (قراءة بصلاحية القراءة، والباقي لجلسة أحمد)
    if (path === '/api/pieces/combos' && method === 'GET') return canRead && bank ? run(() => bank.list({ product: query.get('product') ?? undefined, state: query.get('state') ?? undefined, limit: Number.parseInt(query.get('limit') ?? '', 10), newest: query.get('newest') === '1' }).then((combos) => ({ combos }))) : fail(403, 'forbidden');
    if (path === '/api/pieces/combos/counts' && method === 'GET') return canRead && bank ? run(() => bank.counts({ product: query.get('product') ?? '' })) : fail(403, 'forbidden');
    if (path === '/api/pieces/combos/plan' && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden');
      const b = await body();
      return run(() => bank.plan({ product: b?.product, acknowledge: b?.acknowledge === true }, principal.name));
    }
    if (path === '/api/pieces/combos/queue' && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden');
      const b = await body();
      return run(() => bank.queue({ product: b?.product, expectJobs: b?.expectJobs }, principal.name));
    }
    if (path === '/api/pieces/combos/watched' && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden');
      const b = await body();
      return run(() => bank.watched({ product: b?.product, expect: b?.expect }, principal.name));
    }
    const cw = new RegExp(`^/api/pieces/combos/(${UUID})/watched$`, 'i').exec(path);
    if (cw && method === 'POST') return sessionOnly && bank ? run(() => bank.watched({ id: cw[1] }, principal.name)) : fail(403, 'forbidden');
    const cv = new RegExp(`^/api/pieces/combos/(${UUID})/verdict$`, 'i').exec(path);
    if (cv && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden');
      const b = await body();
      return run(() => bank.verdict({ id: cv[1], verdict: b?.verdict }, principal.name));
    }
    const cg = new RegExp(`^/api/pieces/combos/(${UUID})$`, 'i').exec(path);
    if (cg && method === 'GET') return canRead && bank ? run(() => bank.get(cg[1])) : fail(403, 'forbidden');
    const cc = new RegExp(`^/api/pieces/combos/(${UUID})/cancel$`, 'i').exec(path);
    if (cc && method === 'POST') return sessionOnly && bank ? run(() => bank.cancel(cc[1], principal.name)) : fail(403, 'forbidden');
    const sc = new RegExp(`^/api/pieces/(${UUID})/score$`, 'i').exec(path);
    if (sc && method === 'POST') {
      if (!sessionOnly || !bank) return fail(403, 'forbidden');
      const b = await body();
      if (!b || typeof b !== 'object' || !Object.hasOwn(b, 'score')) return fail(422, 'bad_score'); // لازم الحقل ظاهر: null = تصفير
      return run(() => bank.score(sc[1], b.score, principal.name));
    }
    if (path === '/api/pieces/summary' && method === 'GET') return canRead ? run(async () => ({ summary: await pieces.summary(), types: pieces.types(), sources: pieces.sources() })) : fail(403, 'forbidden');
    const pr = new RegExp(`^/api/pieces/(${UUID})/retire$`, 'i').exec(path);
    if (pr && method === 'POST') return sessionOnly ? run(() => pieces.retire(pr[1], principal.name)) : fail(403, 'forbidden');
    return fail(405, 'method_not_allowed');
  }
  // الماكينة اللي بتغذّي حالها: جلسة أحمد بس. الحالة وتشغيل حلقة هلق (الحلقة بتحترم مفاتيح التشغيل: مطفية = ما بتعمل شي).
  if (feeder && (path === '/api/feed/status' || path === '/api/feed/run')) {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (method !== (path === '/api/feed/run' ? 'POST' : 'GET')) return fail(405, 'method_not_allowed');
    return { status: 200, body: path === '/api/feed/run' ? await feeder.run() : await feeder.status() };
  }
  if (jobs && path.startsWith('/api/jobs')) return jobRoute({ method, path, query, principal, body, jobs, tokens, mcp });
  return fail(405, 'method_not_allowed');
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

async function jobRoute({ method, path, query, principal, body, jobs, tokens, mcp }) {
  const need = (scope) => principal.scopes.includes(scope);
  const sessionOnly = principal.kind === 'session';
  const roles = jobs.roles();
  const ROLE_KEYS = jobs.roleKeys(); // مفتاح لكل دور بالبيانات: اسم وصلاحيات ضيّقة (المفتاح الجديد ما بيصنع مفاتيح ولا بيقرا غير لوحة الشغل)
  const mine = rolesOf(principal.scopes, roles);
  const run = async (fn) => {
    try {
      return { status: 200, body: await fn() };
    } catch (e) {
      if (e.status) return fail(e.status, e.message);
      throw e;
    }
  };
  const worker = () => mine.length > 0; // المنفّذ: توكن بصلاحية دور، أو جلسة أحمد (بتحدّد الدور صراحة بالـrole)

  if (path === '/api/jobs' && method === 'GET') {
    if (!need('jobs:put')) return fail(403, 'forbidden');
    const n = Number.parseInt(query.get('limit') ?? '', 10);
    return run(async () => ({ jobs: await jobs.list({ status: query.get('status') ?? undefined, type: query.get('type') ?? undefined, limit: Number.isFinite(n) ? n : undefined }), types: jobs.types() }));
  }
  if (path === '/api/jobs' && method === 'POST') {
    if (!need('jobs:put')) return fail(403, 'forbidden');
    const d = (await body()) ?? {};
    const r = await run(() => jobs.put({ type: d.type, ref: d.ref, payload: d.payload }, principal.name));
    return r.status === 200 ? { status: 201, body: r.body } : r;
  }
  if (path === '/api/jobs/downloads' && method === 'GET') return need('jobs:put') ? run(() => jobs.downloads({ limit: Number.parseInt(query.get('limit') ?? '', 10) })) : fail(403, 'forbidden');
  if (path === '/api/jobs/summary' && method === 'GET') return need('jobs:put') ? run(async () => ({ summary: await jobs.summary() })) : fail(403, 'forbidden');
  if (path === '/api/jobs/take' && method === 'POST') {
    if (!worker()) return fail(403, 'forbidden');
    const d = (await body()) ?? {};
    let role = mine[0];
    if (mine.length > 1) {
      if (!mine.includes(d.role)) return fail(422, 'bad_role');
      role = d.role;
    }
    return run(async () => ({ job: await jobs.take({ role, types: d.types }, principal.name) }));
  }
  const jm = new RegExp(`^/api/jobs/(${UUID})/(heartbeat|finish|fail)$`, 'i').exec(path);
  if (jm && method === 'POST') {
    if (!worker()) return fail(403, 'forbidden');
    const d = (await body()) ?? {};
    if (jm[2] === 'heartbeat') return run(async () => ({ job: await jobs.heartbeat(jm[1], principal.name, d.progress) }));
    if (jm[2] === 'finish') return run(async () => ({ job: await jobs.finish(jm[1], principal.name, { driveUrl: d.driveUrl, result: d.result }) }));
    return run(async () => ({ job: await jobs.fail(jm[1], principal.name, d.reason) }));
  }
  // أحمد بس: إرجاع للطابور، إلغاء، «سكّرتها بإيدي»، المفاتيح
  const am = new RegExp(`^/api/jobs/(${UUID})/(requeue|cancel|done)$`, 'i').exec(path);
  if (am && method === 'POST') {
    if (!sessionOnly) return fail(403, 'forbidden');
    const d = (await body()) ?? {};
    if (am[2] === 'requeue') return run(async () => ({ job: await jobs.requeue(am[1], principal.name) }));
    if (am[2] === 'cancel') return run(async () => ({ job: await jobs.cancel(am[1], principal.name) }));
    return run(async () => ({ job: await jobs.markDone(am[1], principal.name, { driveUrl: d.driveUrl, result: d.result }) }));
  }
  if (path === '/api/jobs/keys') {
    if (!sessionOnly) return fail(403, 'forbidden');
    if (method === 'GET') {
      const all = await tokens.list();
      return {
        status: 200,
        body: { keys: Object.entries(ROLE_KEYS).map(([role, k]) => ({ role, label: k.label ?? roles[role]?.label ?? role, key: all.filter((t) => t.active && t.name === k.name && sameScopes(t.scopes, k.scopes)).map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt }))[0] ?? null })) },
      };
    }
    if (method === 'POST') {
      const d = (await body()) ?? {};
      const k = typeof d.role === 'string' && Object.hasOwn(ROLE_KEYS, d.role) ? ROLE_KEYS[d.role] : null;
      if (!k) return fail(422, 'bad_role');
      if ((await tokens.list()).some((t) => t.active && t.name === k.name && sameScopes(t.scopes, k.scopes))) return fail(409, 'key_exists'); // واحد فعّال لكل دور: بيتلغى أول
      const made = await run(async () => ({ ...(await tokens.create({ name: k.name, scopes: k.scopes }, principal.name)), role: d.role }));
      return made.status === 200 ? { status: 201, body: made.body } : made;
    }
  }
  if (path === '/api/jobs/keys/test' && method === 'POST') {
    if (!sessionOnly) return fail(403, 'forbidden');
    const d = (await body()) ?? {};
    const k = typeof d.role === 'string' && Object.hasOwn(ROLE_KEYS, d.role) ? ROLE_KEYS[d.role] : null;
    if (!k) return fail(422, 'bad_role');
    // نداء حقيقي على البوابة بصلاحيات المفتاح نفسها (من غير المفتاح): بيثبت إن الباب شغّال وشو بيشوف المفتاح
    if (!mcp) return fail(503, 'unavailable');
    const init = await mcp.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { name: 'test', scopes: k.scopes });
    const list = await mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { name: 'test', scopes: k.scopes });
    const seen = (await tokens.list()).find((t) => t.active && t.name === k.name);
    return { status: 200, body: { ok: Boolean(init.body?.result && list.body?.result), tools: (list.body?.result?.tools ?? []).map((t) => t.name), keyActive: Boolean(seen), lastUsedAt: seen?.lastUsedAt ?? null } };
  }
  return fail(405, 'method_not_allowed');
}
