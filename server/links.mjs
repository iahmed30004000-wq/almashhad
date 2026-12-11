// القفل الأول: الرابط. منتجات، حسابات خارجية، روابط. القاعدة هي اللي بتمنع التكرار (UNIQUE)، والكود بيشرح الرفض بالتفصيل.
import { recordEvent } from './events.mjs';
import { PLATFORMS, reduceUrl, resolveShort } from './reduce.mjs';

const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const HANDLE = /^[a-z0-9._-]{1,100}$/; // تقني: أقصى طول لاسم حساب
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const MAX_NAME = 200; // تقني: أقصى طول اسم منتج/سبب
const MAX_LIST = 500; // تقني: أقصى صفوف بقائمة
const DEFAULT_LIST = 50; // تقني: الافتراضي بقائمة الروابط
const MAX_RESOLVES = 4; // تقني: أقصى حلّ روابط مختصرة بنفس الوقت (حماية من الإغراق)

export const normHandle = (h) => {
  const x = String(h ?? '').trim().replace(/^@/, '').toLowerCase();
  return HANDLE.test(x) ? x : null;
};
const linkCode = (seq) => `L${seq}`;
// الجلسة = أحمد (إيميله بيظهر له). التوكن ما بيشوف إيميل: بس «owner» أو اسم توكن
const who = (foundBy, session) => (session || String(foundBy).startsWith('token:') ? foundBy : 'owner');
const originalView = (r, session) => ({ code: linkCode(r.seq), platform: r.platform, canonicalUrl: r.canonical_url, foundBy: who(r.found_by, session), createdAt: r.created_at });
const safeRaw = (url) => {
  try {
    const u = new URL(String(url).trim());
    u.username = '';
    u.password = '';
    return u.toString();
  } catch {
    return String(url).trim();
  }
};

export function createLinks({ pool, resolve = resolveShort }) {
  const tx = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await fn(client);
      // أي رفض (409/422) بنرجّعه كامل: ما بنخلّي أثر (حساب جديد، حدث) من طلب انرفض
      await client.query(r?.status >= 400 ? 'ROLLBACK' : 'COMMIT'); // تقني: أكواد HTTP للخطأ تبدأ من 400
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  };

  let resolving = 0;
  return {
    /** يضيف رابط. { status, body }: 201 انضاف · 409 مكرّر (بيسمّي الأصلي) · 422 مرفوض (bad_url، unresolved، own_page، blocked_source، unknown_product). */
    async addLink({ url, productCode, account }, actor, { session = true, detail = true } = {}) {
      let r = reduceUrl(url);
      if (r.needsResolve) {
        if (resolving >= MAX_RESOLVES) return fail(429, 'busy');
        resolving++;
        try {
          r = await resolve(r.url);
        } finally {
          resolving--;
        }
      }
      if (r.error) return fail(422, r.error);
      const explicit = account === undefined || account === null || account === '' ? null : normHandle(account);
      if (account && !explicit) return fail(422, 'bad_account');
      // بنفحص الحسابين: اللي بالعنوان واللي بعته الوكيل. ما بيصير إخفاء صفحتي بحقل account مختلف
      const handles = [...new Set([r.handle, explicit].filter(Boolean))];
      const handle = r.handle ?? explicit ?? null;
      return tx(async (db) => {
        let accountId = null;
        if (handles.length) {
          const rows = (await db.query('SELECT id, handle, is_own, blocked_reason FROM source_account WHERE platform = $1 AND handle = ANY($2)', [r.platform, handles])).rows;
          const own = rows.find((a) => a.is_own);
          if (own) return detail ? fail(422, 'own_page', { platform: r.platform, account: own.handle }) : fail(422, 'refused');
          const blocked = rows.find((a) => a.blocked_reason);
          if (blocked) return detail ? fail(422, 'blocked_source', { platform: r.platform, account: blocked.handle, reason: blocked.blocked_reason }) : fail(422, 'refused');
          accountId = rows.find((a) => a.handle === handle)?.id ?? null;
        }
        let productId = null;
        if (productCode) {
          const p = (await db.query('SELECT id FROM product WHERE lower(code) = lower($1) AND active', [String(productCode)])).rows[0];
          if (!p) return fail(422, 'unknown_product');
          productId = p.id;
        }
        // الأصلي (إن وجد) قبل أي كتابة: الرفض ما بحرق رقم من التسلسل، وما بيكتب حساب
        const origQ = r.id === null
          ? ['SELECT seq, platform, canonical_url, found_by, created_at FROM link WHERE platform_video_id IS NULL AND canonical_url = $1', [r.canonical]]
          : ['SELECT seq, platform, canonical_url, found_by, created_at FROM link WHERE platform = $1 AND platform_video_id = $2', [r.platform, r.id]];
        const before = (await db.query(...origQ)).rows[0];
        if (before) return fail(409, 'duplicate', { original: originalView(before, session) });
        if (handle && !accountId) {
          // حساب خارجي جديد: بنسجّله (مش صفحتنا، مش ممنوع) لنقدر نعلّمه لاحقاً
          const ins = await db.query('INSERT INTO source_account (platform, handle) VALUES ($1, $2) ON CONFLICT (platform, handle) DO NOTHING RETURNING id', [r.platform, handle]);
          accountId = ins.rows[0]?.id ?? (await db.query('SELECT id FROM source_account WHERE platform = $1 AND handle = $2', [r.platform, handle])).rows[0].id;
          if (ins.rowCount) await recordEvent(db, { actor, verb: 'account.create', entity: 'account', entityId: accountId, summary: `${r.platform}:${handle}` });
        }
        const ins = await db.query(
          `INSERT INTO link (platform, platform_video_id, canonical_url, raw_url, account_id, found_by, found_for_product)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id, seq`,
          [r.platform, r.id, r.canonical, safeRaw(url), accountId, actor, productId],
        );
        if (!ins.rowCount) {
          // سباق: واحد تاني سبقنا بين الفحص والإدخال. القفل (UNIQUE) ضرب، بنجيب الأصلي ونسمّيه
          const orig = (await db.query(...origQ)).rows[0];
          return fail(409, 'duplicate', { original: orig ? originalView(orig, session) : null });
        }
        const { id, seq } = ins.rows[0];
        await recordEvent(db, { actor, verb: 'link.add', entity: 'link', entityId: id, summary: `${linkCode(seq)} ${r.platform}${r.id ? `:${r.id}` : ''}` });
        return { status: 201, body: { link: { id, code: linkCode(seq), platform: r.platform, platformVideoId: r.id, canonicalUrl: r.canonical } } };
      });
    },

    async listLinks(limit, { session = true } = {}) {
      const n = Math.min(Math.max(Number.isFinite(limit) ? limit : DEFAULT_LIST, 1), MAX_LIST);
      const rows = (await pool.query('SELECT l.seq, l.platform, l.platform_video_id AS "platformVideoId", l.canonical_url AS "canonicalUrl", l.state, l.found_by AS "foundBy", l.created_at AS "createdAt", p.code AS "productCode", a.handle AS account FROM link l LEFT JOIN product p ON p.id = l.found_for_product LEFT JOIN source_account a ON a.id = l.account_id ORDER BY l.seq DESC LIMIT $1', [n])).rows;
      return rows.map(({ seq, foundBy, ...x }) => ({ code: linkCode(seq), ...x, foundBy: who(foundBy, session) }));
    },

    async listProducts() {
      return (await pool.query('SELECT code, name, kind, active, created_at AS "createdAt" FROM product ORDER BY lower(code)')).rows;
    },
    async saveProduct({ code, name, kind, active }, actor) {
      if (typeof code !== 'string' || !CODE.test(code)) return fail(422, 'bad_code');
      if (typeof name !== 'string' || !name.trim() || name.length > MAX_NAME) return fail(422, 'bad_name');
      if (kind !== 'exact' && kind !== 'fit') return fail(422, 'bad_kind');
      if (active !== undefined && typeof active !== 'boolean') return fail(422, 'bad_active');
      return tx(async (db) => {
        const r = await db.query(
          `INSERT INTO product (code, name, kind, active) VALUES ($1, $2, $3, COALESCE($4, true))
           ON CONFLICT (lower(code)) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, active = COALESCE($4, product.active)
           RETURNING id, code, (xmax = 0) AS created`,
          [code, name.trim(), kind, active ?? null],
        );
        await recordEvent(db, { actor, verb: r.rows[0].created ? 'product.create' : 'product.update', entity: 'product', entityId: r.rows[0].id, summary: `${r.rows[0].code} ${kind}` });
        return { status: r.rows[0].created ? 201 : 200, body: { ok: true } };
      });
    },

    async listAccounts({ own = false } = {}) {
      return (await pool.query(`SELECT id, platform, handle, is_own AS "isOwn", blocked_reason AS "blockedReason" FROM source_account ${own ? 'WHERE is_own' : ''} ORDER BY platform, handle LIMIT $1`, [MAX_LIST])).rows;
    },
    /** إنشاء/تعديل حساب خارجي: «صفحتي» (isOwn) أو «مصدر ممنوع» (blockedReason). */
    async saveAccount({ platform, handle, isOwn, blockedReason }, actor) {
      const h = normHandle(handle);
      if (!PLATFORMS.includes(platform)) return fail(422, 'bad_platform');
      if (!h) return fail(422, 'bad_account');
      if (isOwn !== undefined && typeof isOwn !== 'boolean') return fail(422, 'bad_is_own');
      if (blockedReason !== undefined && blockedReason !== null && (typeof blockedReason !== 'string' || !blockedReason.trim() || blockedReason.length > MAX_NAME)) return fail(422, 'bad_reason');
      return tx(async (db) => {
        const r = await db.query(
          `INSERT INTO source_account (platform, handle, is_own, blocked_reason) VALUES ($1, $2, COALESCE($3, false), $4)
           ON CONFLICT (platform, handle) DO UPDATE SET is_own = COALESCE($3, source_account.is_own),
             blocked_reason = CASE WHEN $5 THEN $4 ELSE source_account.blocked_reason END
           RETURNING id, (xmax = 0) AS created, is_own, blocked_reason`,
          [platform, h, isOwn ?? null, blockedReason?.trim() ?? null, blockedReason !== undefined],
        );
        const row = r.rows[0];
        await recordEvent(db, { actor, verb: row.created ? 'account.create' : 'account.update', entity: 'account', entityId: row.id, summary: `${platform}:${h} own=${row.is_own} blocked=${row.blocked_reason ? 'yes' : 'no'}` });
        return { status: row.created ? 201 : 200, body: { ok: true } };
      });
    },
  };
}
