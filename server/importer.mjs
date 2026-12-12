// الاستيراد: بيقرا ملف من درايف (قراءة بس)، بيطبّق ربط الأعمدة (بيانات)، وبيكتب بنفس أقفال المرحلة 5.
// القاعدة: كل صف داخل = انخزن + تعدّل + ما تغيّر + انرفض (مع سبب)، للصف الأخير. والقاعدة نفسها بتفحص الحساب.
import { createHash } from 'node:crypto';
import { recordEvent } from './events.mjs';
import { fileIdOf } from './google.mjs';

const fail = (status, error, extra = {}) => ({ status, body: { error, ...extra } });
const CELL_MAX = 500; // تقني: أقصى طول خلية بنخزّنها
const MAX_ROWS = 50000; // تقني: أقصى صفوف بتشغيلة (فوقها بنرفض التشغيلة كاملة بسبب واضح)
const MAX_COLS = 60; // تقني: أقصى أعمدة بنقراها
const KEEP_RUNS = 20; // تقني: كم تشغيلة بنحتفظ بسجلها لكل مصدر
const EXTRA_KEY_MAX = 100; // تقني: حد طول اسم عمود إضافي
const REFUSAL_CHUNK = 200; // تقني: حجم دفعة كتابة المرفوضات
const HEADER_SCAN_ROWS = 10; // تقني: كم سطر بنفتّش فيهم عن سطر العناوين
const STALE_RUN_MS = 60 * 60 * 1000; // تقني: تشغيلة عالقة أكتر من ساعة بتنحسب فاشلة
const SAMPLE_ROWS = 3; // تقني: عدد صفوف المعاينة
const DEFAULT_RUNS = 20; // تقني: كم تشغيلة بنعرض افتراضياً
const LIST_MAX = 200; // تقني: أقصى صفوف رفض بالرد
const MAX_REFUSALS_STORED = 5000; // تقني: أقصى صفوف رفض منخزّنة للتشغيلة (الباقي بيتعدّ بس)
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/; // تقني: شكل الكود
const AD_ID = /^[A-Za-z0-9_-]{3,64}$/; // تقني: شكل معرّف الإعلان

/** الحقول لكل نوع، والعناوين المعروفة (بعد التطبيع). required = لازم يتلاقى. */
export const ENTITIES = {
  links: { fields: { url: ['url', 'link', 'الرابط', 'رابط', 'رابط الفيديو', 'رابط المرجع', 'رابط مرجعي', 'reference', 'reference link', 'source url'], product: ['product', 'product code', 'المنتج', 'كود المنتج', 'منتج'], account: ['account', 'handle', 'الحساب', 'اسم الحساب', 'صاحب الحساب'] }, required: ['url'] },
  videos: {
    fields: {
      code: ['code', 'video code', 'creative code', 'video', 'id', 'الكود', 'كود', 'كود الفيديو', 'رقم الفيديو', 'كود الكرييتيف'],
      product: ['product', 'product code', 'المنتج', 'كود المنتج', 'منتج'],
      title: ['title', 'name', 'العنوان', 'الاسم', 'اسم', 'اسم الفيديو'],
      state: ['state', 'status', 'الحالة', 'حالة'],
      hook: ['hook', 'هوك', 'الهوك', 'الجملة الافتتاحية'],
      scenario: ['scenario', 'script', 'سيناريو', 'السيناريو', 'النص'],
      reference: ['reference', 'reference link', 'source', 'رابط المرجع', 'رابط مرجعي', 'المرجع', 'الرابط', 'رابط'],
      parent: ['parent', 'parent code', 'based on', 'الأصل', 'الفيديو الأصلي', 'مبني على'],
    },
    required: ['code'],
  },
  ads: { fields: { ad: ['ad id', 'ad_id', 'ad', 'معرف الاعلان', 'معرّف الإعلان', 'رقم الاعلان', 'رقم الإعلان'], video: ['video', 'video code', 'creative code', 'code', 'كود الفيديو', 'الكود', 'كود'], name: ['ad name', 'name', 'اسم الاعلان', 'اسم الإعلان'], country: ['country', 'الدولة', 'البلد'] }, required: ['ad', 'video'] },
  products: { fields: { code: ['code', 'product code', 'sku', 'الكود', 'كود المنتج', 'كود'], name: ['name', 'product', 'product name', 'الاسم', 'اسم', 'اسم المنتج', 'المنتج'], kind: ['kind', 'type', 'النوع'], active: ['active', 'فعال', 'نشط'] }, required: ['code', 'name'] },
};

const norm = (h) =>
  String(h ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[_\-./]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** الحقول النصية الحرة (فيها كلام ممكن يحتوي جوال): بتنقنّع. المعرّفات (كود، إعلان، منتج، رابط) ما بتنقنّع لأن أرقامها الطويلة معرّفات مش جوالات. */
export const FREE_TEXT = new Set(['title', 'state', 'hook', 'scenario', 'name', 'kind']);

/** نظّف خلية: بدون رموز تحكم، بطول محدود، وأي رقم طويل (شكل جوال) بينخفي (قاعدة: ولا بيانات زبائن). */
const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g; // أرقام هندية/فارسية: بنحوّلها للغربية قبل فحص الجوال
const toWestern = (c) => String(c.charCodeAt(0) % 16); // تقني: الأرقام الهندية تبدأ عند مضاعف 16 (0660، 06F0)
const PHONE = /[+(]?\d[\d\s().-]{8,}\d/g;
/** يقصّ بالرموز (مش بوحدات UTF-16) عشان ما يتقطّع إيموجي ويطلع نص جيسون غلط. */
const cut = (t, n) => (t.length <= n ? t : Array.from(t).slice(0, n).join(''));

/** نظّف خلية: بدون رموز تحكم ولا نصف-رموز، بطول محدود، وأي رقم طويل (شكل جوال) بينخفي (قاعدة: ولا بيانات زبائن). */
export const cleanCell = (v, mask = true) => {
  // eslint-disable-next-line no-control-regex -- بنشيل رموز التحكم عن قصد
  const t = String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(ARABIC_DIGITS, toWestern).trim().toWellFormed();
  // عناوين الفيديو فيها معرّفات رقمية طويلة بالمسار (مش جوالات): بنخفي بس الأرقام الطويلة بوسائط الاستعلام. روابط واتساب رقمها جوال: بتتعامل كنص.
  const link = /^https?:\/\//i.test(t) && !/^https?:\/\/([a-z0-9-]+\.)*(wa\.me|whatsapp\.com)\//i.test(t);
  if (!mask) return cut(t, CELL_MAX);
  if (!link) return cut(t.replace(PHONE, '[رقم]'), CELL_MAX);
  const q = t.indexOf('?');
  return cut(q < 0 ? t : t.slice(0, q) + t.slice(q).replace(PHONE, '[رقم]'), CELL_MAX);
};

/** يلاقي سطر العناوين ويحسب الربط الفعلي: حقل ← فهرس العمود. mapping من المستخدم بيغلب التخمين.
 *  بنفضّل السطر اللي فيه كل الحقول المطلوبة؛ بعدين الأكتر تطابق. الأسطر فوقه بتنعدّ (skipped) وتظهر بالشاشة. */
export function locate(entity, rows, mapping = {}) {
  const def = ENTITIES[entity];
  const want = new Map(Object.entries(def.fields).map(([f, names]) => [f, new Set(names.map(norm))]));
  const pick = (headers) => {
    const idx = {};
    for (const [f] of want) {
      const given = mapping[f];
      const i = typeof given === 'string' && given.trim() ? headers.findIndex((h) => norm(h) === norm(given)) : headers.findIndex((h) => want.get(f).has(norm(h)));
      if (i >= 0) idx[f] = i;
    }
    return idx;
  };
  let headerRow = Number.isInteger(mapping.headerRow) ? mapping.headerRow : -1;
  if (headerRow < 0) {
    let best = -1;
    let bestKey = [0, 0];
    for (let r = 0; r < Math.min(rows.length, HEADER_SCAN_ROWS); r++) {
      const idx = pick(rows[r].slice(0, MAX_COLS));
      const key = [def.required.every((f) => f in idx) ? 1 : 0, Object.keys(idx).length];
      if (key[1] > 0 && (key[0] > bestKey[0] || (key[0] === bestKey[0] && key[1] > bestKey[1]))) [best, bestKey] = [r, key];
    }
    headerRow = best;
  }
  if (headerRow < 0 || !rows[headerRow]) return { headerRow: -1, index: {}, headers: [], missing: def.required };
  const raw = rows[headerRow].slice(0, MAX_COLS);
  const index = pick(raw);
  return { headerRow, index, headers: raw.map((h) => cleanCell(h, false)), missing: def.required.filter((f) => !(f in index)) };
}

const hashOf = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const isTrue = (v) => /^(1|true|yes|y|نعم|فعال|نشط|✓)$/i.test(String(v).trim());
const isFalse = (v) => /^(0|false|no|n|لا|موقوف|ملغي)$/i.test(String(v).trim());
const isDbRule = (e) => typeof e?.code === 'string' && e.code.startsWith('23'); // تقني: فئة 23 = مخالفة قيد بالقاعدة (متوقعة، بتتحوّل لرفض صف)

export function createImporter({ pool, google, links }) {
  const get = async (id) => (await pool.query('SELECT id, entity, file_id AS "fileId", tab, mapping, active FROM import_source WHERE id = $1', [id])).rows[0];
  const inflight = new Set(); // تشغيلات بالخلفية (بننتظرها عند الإيقاف)

  async function rowsOf(src) {
    const rows = await google.rows(src.fileId, src.tab ?? undefined);
    if (rows.length > MAX_ROWS) throw Object.assign(new Error('too_many_rows'), { code: 'too_many_rows' });
    return rows;
  }

  async function productId(code) {
    if (!code) return { id: null };
    const r = (await pool.query('SELECT id FROM product WHERE lower(code) = lower($1)', [code])).rows[0];
    return r ? { id: r.id } : { error: 'unknown_product' };
  }

  /** رابط (خلية) بيدخل من قفل المرحلة 5. بيرجّع { id } أو { refused: reason } أو التكرار (الأصلي). */
  async function linkOf(url, productCode, account, actor) {
    const r = await links.addLink({ url, productCode: productCode || undefined, account: account || undefined }, actor, { session: true, detail: true });
    if (r.status === 201) return { id: r.body.link.id, created: true, code: r.body.link.code };
    if (r.status === 409) {
      const m = /^L(\d+)$/.exec(String(r.body.original?.code ?? ''));
      const row = m ? (await pool.query('SELECT id FROM link WHERE seq = $1', [Number(m[1])])).rows[0] : null;
      return { id: row?.id ?? null, created: false, code: r.body.original?.code, foundBy: r.body.original?.foundBy };
    }
    return { refused: r.body.error };
  }

  // المفاتيح (seen) بتنضاف بعد النجاح بس: صف فاشل ما بيحرق مفتاحه على صف صحيح بعده.
  const handlers = {
    async links(v, ctx) {
      if (!v.url) return { refuse: 'missing_url' };
      const l = await linkOf(v.url, v.product, v.account, ctx.actor);
      if (l.refused) return { refuse: l.refused };
      if (l.created) {
        ctx.seen.add(l.code);
        return { result: 'stored' };
      }
      // الروابط إضافة فقط: نفس الرابط من نفس المصدر بتشغيلة سابقة = ما تغيّر (تعديل المنتج/الحساب على رابط موجود مش مدعوم). تكرار داخل الملف أو من مصدر ثاني = رفض واسم الأصلي.
      if (!ctx.seen.has(l.code) && l.foundBy === ctx.actor) {
        ctx.seen.add(l.code);
        return { result: 'unchanged' };
      }
      return { refuse: 'duplicate', detail: l.code };
    },

    async products(v, ctx) {
      if (!CODE.test(v.code ?? '')) return { refuse: 'bad_code' };
      if (!v.name) return { refuse: 'missing_name' };
      const key = v.code.toLowerCase();
      if (ctx.seen.has(key)) return { refuse: 'duplicate_in_file', detail: v.code };
      const active = isFalse(v.active ?? '') ? false : isTrue(v.active ?? '') ? true : null;
      const cur = (await pool.query('SELECT id, name, kind, active FROM product WHERE lower(code) = lower($1)', [v.code])).rows[0];
      // عمود النوع غير موجود بالملف: ما بنلمس النوع الموجود (ما بنحوّل «دقيق» لـ«مناسب» بالغلط)
      const kind = 'kind' in v ? (/exact|دقيق|نفس/i.test(v.kind ?? '') ? 'exact' : 'fit') : (cur?.kind ?? 'fit');
      if (cur && cur.name === v.name && cur.kind === kind && (active === null || cur.active === active)) {
        ctx.seen.add(key);
        return { result: 'unchanged' };
      }
      const saved = await links.saveProduct({ code: v.code, name: v.name, kind, active: active ?? undefined }, ctx.actor);
      if (saved.status >= 400) return { refuse: saved.body.error }; // تقني: أكواد HTTP للخطأ تبدأ من 400
      ctx.seen.add(key);
      return { result: cur ? 'updated' : 'stored' };
    },

    async videos(v, ctx) {
      if (!CODE.test(v.code ?? '')) return { refuse: 'bad_code' };
      const key = v.code.toLowerCase();
      if (ctx.seen.has(key)) return { refuse: 'duplicate_in_file', detail: v.code };
      const p = await productId(v.product);
      if (p.error) return { refuse: p.error, detail: v.product };
      let linkId = null;
      let refNote = null;
      if (v.reference) {
        const l = await linkOf(v.reference, v.product, undefined, ctx.actor);
        if (l.refused) refNote = l.refused; // الفيديو بيبقى؛ الرابط المرفوض بينكتب كملاحظة
        else linkId = l.id;
      }
      const extra = { ...ctx.extra, ...(refNote ? { referenceRefused: refNote } : {}) };
      const row = { code: v.code, product: v.product ?? '', title: v.title ?? null, state: v.state ?? null, hook: v.hook ?? null, scenario: v.scenario ?? null, linkId, parent: v.parent ?? null, extra };
      const hash = hashOf(row);
      const cur = (await pool.query('SELECT id, row_hash FROM video WHERE lower(code) = $1', [key])).rows[0];
      if (cur?.row_hash === hash) {
        ctx.seen.add(key);
        return { result: 'unchanged' };
      }
      if (cur) {
        await pool.query('UPDATE video SET code = $11, product_id = $2, title = $3, state = $4, hook_text = $5, scenario = $6, reference_link_id = $7, parent_code = $8, extra = $9, row_hash = $10, updated_at = now() WHERE id = $1', [cur.id, p.id, row.title, row.state, row.hook, row.scenario, linkId, row.parent, extra, hash, v.code]);
        ctx.seen.add(key);
        return { result: 'updated' };
      }
      await pool.query('INSERT INTO video (code, product_id, title, state, hook_text, scenario, reference_link_id, parent_code, extra, row_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [v.code, p.id, row.title, row.state, row.hook, row.scenario, linkId, row.parent, extra, hash]);
      ctx.seen.add(key);
      return { result: 'stored' };
    },

    async ads(v, ctx) {
      if (!AD_ID.test(v.ad ?? '')) return { refuse: 'bad_ad_id' };
      if (ctx.seen.has(v.ad)) return { refuse: 'duplicate_in_file', detail: v.ad };
      const vid = (await pool.query('SELECT id FROM video WHERE lower(code) = lower($1)', [v.video ?? ''])).rows[0];
      if (!vid) return { refuse: 'unknown_video', detail: v.video ?? '' };
      const hash = hashOf({ video: vid.id, name: v.name ?? null, country: v.country ?? null });
      const cur = (await pool.query('SELECT video_id, row_hash FROM video_ad WHERE ad_id = $1', [v.ad])).rows[0];
      if (cur?.row_hash === hash) {
        ctx.seen.add(v.ad);
        return { result: 'unchanged' };
      }
      if (cur) {
        await pool.query('UPDATE video_ad SET video_id = $2, ad_name = $3, country = $4, row_hash = $5 WHERE ad_id = $1', [v.ad, vid.id, v.name ?? null, v.country ?? null, hash]);
        ctx.seen.add(v.ad);
        return { result: 'updated' };
      }
      await pool.query('INSERT INTO video_ad (ad_id, video_id, ad_name, country, row_hash) VALUES ($1,$2,$3,$4,$5)', [v.ad, vid.id, v.name ?? null, v.country ?? null, hash]);
      ctx.seen.add(v.ad);
      return { result: 'stored' };
    },
  };

  return {
    /** عند بدء الخادم: أي تشغيلة كانت شغّالة وقت الإيقاف بتنعلّم «انقطعت» (وإلا بتحجز مصدرها). */
    async recover() {
      await pool.query("UPDATE import_run SET state = 'failed', finished_at = now(), error = 'interrupted' WHERE state = 'running'");
    },
    /** عند الإيقاف: بننتظر التشغيلات اللي بالخلفية تخلص قبل ما نسكّر القاعدة. */
    async drain() {
      await Promise.allSettled([...inflight]);
    },

    async listSources() {
      return (
        await pool.query(
          `SELECT s.id, s.entity, s.file_id AS "fileId", s.tab, s.mapping, s.active,
                  (SELECT row_to_json(r) FROM (SELECT id, state, rows_in AS "in", stored, updated, unchanged, refused, blank, skipped_head AS "skippedHead", error FROM import_run WHERE source_id = s.id ORDER BY started_at DESC LIMIT 1) r) AS "lastRun"
           FROM import_source s ORDER BY s.id`,
        )
      ).rows;
    },

    async saveSource({ id, entity, file, tab, mapping, active }, actor) {
      if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return fail(422, 'bad_id');
      if (!ENTITIES[entity]) return fail(422, 'bad_entity');
      const fileId = fileIdOf(file);
      if (!fileId) return fail(422, 'bad_file');
      if (tab !== undefined && tab !== null && (typeof tab !== 'string' || !tab.trim() || tab.length > 100)) return fail(422, 'bad_tab'); // تقني: حد طول اسم الورقة
      const m = {};
      for (const [k, v] of Object.entries(mapping ?? {})) {
        if (k === 'headerRow') {
          if (!Number.isInteger(v) || v < 0 || v > HEADER_SCAN_ROWS * 10) return fail(422, 'bad_mapping'); // تقني: سقف رقم سطر العناوين
          m.headerRow = v;
        } else if (Object.hasOwn(ENTITIES[entity].fields, k) && typeof v === 'string' && v.trim() && v.length <= 100) m[k] = v.trim(); // تقني: حد طول اسم عمود
        else return fail(422, 'bad_mapping');
      }
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await client.query(
          `INSERT INTO import_source (id, entity, file_id, tab, mapping, active) VALUES ($1,$2,$3,$4,$5,COALESCE($6,true))
           ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity, file_id = EXCLUDED.file_id, tab = EXCLUDED.tab, mapping = EXCLUDED.mapping, active = COALESCE($6, import_source.active)
           RETURNING (xmax = 0) AS created`,
          [id, entity, fileId, tab ?? null, m, typeof active === 'boolean' ? active : null],
        );
        await recordEvent(client, { actor, verb: r.rows[0].created ? 'import.source.create' : 'import.source.update', entity: 'import_source', entityId: id, summary: `${entity}` });
        await client.query('COMMIT');
        return { status: r.rows[0].created ? 201 : 200, body: { ok: true } };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },

    /** معاينة بدون كتابة: العناوين، الربط المحسوب، الناقص، وعيّنة. */
    async preview(id) {
      const src = await get(id);
      if (!src) return fail(404, 'unknown_source');
      let rows;
      try {
        rows = await rowsOf(src);
      } catch (e) {
        return fail(502, e.code ?? 'google_error');
      }
      const loc = locate(src.entity, rows, src.mapping);
      const data = loc.headerRow < 0 ? [] : rows.slice(loc.headerRow + 1).filter((r) => r.some((c) => String(c).trim()));
      const mapped = Object.fromEntries(Object.keys(ENTITIES[src.entity].fields).map((f) => [f, f in loc.index ? loc.headers[loc.index[f]] : null]));
      return {
        status: 200,
        body: { entity: src.entity, headerRow: loc.headerRow, headers: loc.headers, mapped, missing: loc.missing, rowCount: data.length, skippedHead: Math.max(loc.headerRow, 0), sample: data.slice(0, SAMPLE_ROWS).map((r) => r.slice(0, MAX_COLS).map((c) => cleanCell(c))) },
      };
    },

    /** wait=false: بيرجع 202 فوراً والشغل بيكمّل بالخلفية؛ الشاشة بتسأل عن التشغيلات. wait=true (للفحوص): بيرجع النتيجة.
     *  تشغيلة وحدة بنفس الوقت للكل (ما بنخلّي الاستيراد يكتم القاعدة عن الدخول). */
    async run(id, actor, { wait = true } = {}) {
      const src = await get(id);
      if (!src || !src.active) return fail(404, 'unknown_source');
      if (inflight.size) return fail(409, 'already_running');
      await pool.query("UPDATE import_run SET state = 'failed', finished_at = now(), error = 'stale' WHERE source_id = $1 AND state = 'running' AND started_at < now() - ($2 || ' milliseconds')::interval", [id, String(STALE_RUN_MS)]);
      const run = await (async () => {
        try {
          return (await pool.query('INSERT INTO import_run (source_id, started_by) VALUES ($1, $2) RETURNING id', [id, actor])).rows[0];
        } catch (e) {
          if (e.code === '23505') return null; // فيه تشغيلة شغّالة لنفس المصدر (الفهرس الفريد)
          throw e;
        }
      })();
      if (!run) return fail(409, 'already_running');
      const c = { in: 0, stored: 0, updated: 0, unchanged: 0, refused: 0, blank: 0, skippedHead: 0 };
      const finish = async (state, error = null) => {
        await pool.query("UPDATE import_run SET state = $2, finished_at = now(), rows_in = $3, stored = $4, updated = $5, unchanged = $6, refused = $7, blank = $8, skipped_head = $9, error = $10 WHERE id = $1 AND state = 'running'", [run.id, state, c.in, c.stored, c.updated, c.unchanged, c.refused, c.blank, c.skippedHead, error]);
        await recordEvent(pool, { actor, verb: 'import.run', entity: 'import_source', entityId: id, summary: `${state} in=${c.in} stored=${c.stored} updated=${c.updated} unchanged=${c.unchanged} refused=${c.refused}` });
        // نحتفظ بآخر تشغيلات المصدر بس (سجل الرفض بيكبر)
        await pool.query('DELETE FROM import_refusal WHERE run_id IN (SELECT id FROM import_run WHERE source_id = $1 ORDER BY started_at DESC OFFSET $2)', [id, KEEP_RUNS]);
        await pool.query('DELETE FROM import_run WHERE id IN (SELECT id FROM import_run WHERE source_id = $1 ORDER BY started_at DESC OFFSET $2)', [id, KEEP_RUNS]);
        return { status: state === 'done' ? 200 : 502, body: { runId: run.id, state, ...c, error } };
      };
      const pendingRefusals = [];
      const flushRefusals = async () => {
        if (!pendingRefusals.length) return;
        const b = pendingRefusals.splice(0);
        await pool.query('INSERT INTO import_refusal (run_id, row_no, reason, detail) SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[])', [run.id, b.map((x) => x.row), b.map((x) => x.reason), b.map((x) => x.detail)]);
      };
      const work = async () => {
        let rows;
        try {
          rows = await rowsOf(src);
        } catch (e) {
          return finish('failed', e.code ?? 'google_error');
        }
        const loc = locate(src.entity, rows, src.mapping);
        if (loc.headerRow < 0 || loc.missing.length) return finish('failed', `missing:${loc.missing.join(',')}`);
        c.skippedHead = loc.headerRow;
        const mappedCols = new Set(Object.values(loc.index));
        const ctx = { actor: `import:${id}`, seen: new Set(), extra: {} };
        let storedRefusals = 0;
        for (let i = loc.headerRow + 1; i < rows.length; i++) {
          const r = rows[i].slice(0, MAX_COLS);
          if (!r.some((x) => String(x).trim())) {
            c.blank++;
            continue;
          }
          c.in++;
          const v = {};
          let tooLong = false;
          for (const [f, ix] of Object.entries(loc.index)) {
            const raw = String(r[ix] ?? '');
            if (!FREE_TEXT.has(f) && Array.from(raw.trim()).length > CELL_MAX) tooLong = true; // المعرّف/الرابط ما بنقصّه: بنرفض (القص بيغيّر الهوية)
            v[f] = cleanCell(raw, FREE_TEXT.has(f));
          }
          ctx.extra = {};
          if (src.entity === 'videos') {
            loc.headers.forEach((h, ix) => {
              if (!mappedCols.has(ix) && h && String(r[ix] ?? '').trim()) ctx.extra[cut(h, EXTRA_KEY_MAX)] = cleanCell(r[ix]);
            });
          }
          let out;
          if (tooLong) out = { refuse: 'cell_too_long' };
          else {
            try {
              out = await handlers[src.entity](v, ctx);
            } catch (e) {
              if (!isDbRule(e)) throw e; // عطل حقيقي (اتصال، خطأ برمجي): التشغيلة بتفشل بوضوح مع العدّاد الحالي، ما بنحوّله لرفض صامت
              out = { refuse: 'error' };
            }
          }
          if (out.result) c[out.result]++;
          else {
            c.refused++;
            if (storedRefusals < MAX_REFUSALS_STORED) {
              storedRefusals++;
              pendingRefusals.push({ row: i + 1, reason: out.refuse, detail: out.detail ?? '' });
              if (pendingRefusals.length >= REFUSAL_CHUNK) await flushRefusals();
            }
          }
        }
        await flushRefusals();
        return finish('done');
      };
      const guarded = () =>
        work().catch(async () => {
          // عطل غير متوقع: العدّاد بيتسجّل (اللي انكتب انكتب) والتشغيلة بتنعلّم فاشلة، مش «شغّالة» للأبد
          await flushRefusals().catch(() => {});
          return finish('failed', 'internal').catch(() => fail(500, 'internal', { runId: run.id }));
        });
      if (wait) {
        inflight.add(run.id);
        try {
          return await guarded();
        } finally {
          inflight.delete(run.id);
        }
      }
      inflight.add(run.id);
      void guarded().finally(() => inflight.delete(run.id));
      return { status: 202, body: { runId: run.id } };
    },

    async runs(sourceId, limit = DEFAULT_RUNS) {
      const n = Math.min(Math.max(Number(limit) || DEFAULT_RUNS, 1), LIST_MAX);
      return (await pool.query('SELECT id, source_id AS "sourceId", started_at AS "startedAt", finished_at AS "finishedAt", state, rows_in AS "in", stored, updated, unchanged, refused, blank, skipped_head AS "skippedHead", error FROM import_run WHERE ($1::text IS NULL OR source_id = $1) ORDER BY started_at DESC LIMIT $2', [sourceId ?? null, n])).rows;
    },
    async refusals(runId, limit = LIST_MAX) {
      const n = Math.min(Math.max(Number(limit) || LIST_MAX, 1), LIST_MAX);
      const total = (await pool.query('SELECT refused FROM import_run WHERE id = $1', [runId])).rows[0]?.refused ?? 0;
      const rows = (await pool.query('SELECT row_no AS "row", reason, detail FROM import_refusal WHERE run_id = $1 ORDER BY row_no LIMIT $2', [runId, n])).rows;
      return { rows, total };
    },
    async counts() {
      return (await pool.query('SELECT (SELECT count(*) FROM product)::int AS products, (SELECT count(*) FROM link)::int AS links, (SELECT count(*) FROM video)::int AS videos, (SELECT count(*) FROM video_ad)::int AS ads')).rows[0];
    },
  };
}
