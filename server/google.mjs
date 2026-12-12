// موصّل جوجل (قراءة بس): حساب خدمة من الخزنة ← توكن قصير ← درايف وشيتس. الملفات بتنقرأ وما بتنكتب ولا بتتحرّك.
// الأذونات المطلوبة قراءة فقط. المضيفون ثابتين بالكود (ما في عنوان من المستخدم).
import { createSign } from 'node:crypto';
import { parseCsv } from './csv.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const CHECK_FILES = 30; // تقني: كم ملف بنعرض بفحص القراءة
const CHECK_CELL = 40; // تقني: أقصى طول خلية بالفحص
const CHECK_COLS = 15; // تقني: أقصى أعمدة بالفحص
const CHECK_TABS = 20; // تقني: أقصى أوراق بالفحص
const CHECK_NAME = 120; // تقني: أقصى طول اسم ملف/ورقة بالفحص
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets.readonly';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const FILE_ID = /^[A-Za-z0-9_-]{10,128}$/; // تقني: شكل معرّف ملف جوجل
const CALL_TIMEOUT_MS = 20000; // تقني: مهلة كل طلب لجوجل
const MAX_BYTES = 20 * 1024 * 1024; // تقني: أقصى حجم ملف نصي بنقراه
const TOKEN_LIFETIME_S = 3600; // تقني: عمر توكن جوجل الأقصى
const SKEW_MS = 60000; // تقني: بنجدّد التوكن قبل انتهاءه بدقيقة

const b64u = (b) => Buffer.from(b).toString('base64url');
const err = (code, extra) => Object.assign(new Error(code), { code, ...extra });

/** من رابط درايف/شيتس أو المعرّف نفسه لمعرّف الملف. */
export function fileIdOf(input) {
  const s = String(input ?? '').trim();
  if (FILE_ID.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname !== 'docs.google.com' && u.hostname !== 'drive.google.com') return null;
    const m = /\/d\/([A-Za-z0-9_-]{10,128})/.exec(u.pathname) ?? [null, u.searchParams.get('id')];
    return m[1] && FILE_ID.test(m[1]) ? m[1] : null;
  } catch {
    return null;
  }
}

export function createGoogle({ vault, fetchImpl = fetch, now = () => Date.now() }) {
  let cached = null;
  let pending = null;

  async function call(url, opts = {}) {
    let res;
    try {
      res = await fetchImpl(url, { ...opts, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    } catch {
      throw err('google_unreachable');
    }
    if (res.status === 401 || res.status === 403) {
      if (url !== TOKEN_URL) cached = null; // التوكن ممكن انسحب: نجدّد بالمحاولة الجاية
      throw err('google_denied', { status: res.status });
    }
    if (res.status === 404) throw err('google_not_found');
    if (!res.ok) throw err('google_error', { status: res.status });
    return res;
  }

  function token() {
    if (cached && cached.exp - SKEW_MS > now()) return Promise.resolve(cached.value);
    pending ??= fresh().finally(() => (pending = null)); // طلبات متوازية بتشارك توكن واحد
    return pending;
  }

  async function fresh() {
    const raw = await vault.get('google.serviceAccount');
    if (!raw) throw err((await vault.state?.('google.serviceAccount')) === 'unreadable' ? 'google_key_unreadable' : 'google_key_missing');
    let sa;
    try {
      sa = JSON.parse(raw);
    } catch {
      throw err('google_key_missing');
    }
    const iat = Math.floor(now() / 1000); // تقني: ثواني
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64u(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + TOKEN_LIFETIME_S }));
    const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(sa.private_key);
    const res = await call(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64u(sig)}` }) });
    const j = await res.json();
    if (typeof j.access_token !== 'string') throw err('google_error');
    cached = { value: j.access_token, exp: now() + (Number(j.expires_in) || TOKEN_LIFETIME_S) * 1000 }; // تقني: ms
    return cached.value;
  }

  let checking = null;
  async function runCheck() {
    const list = await (await authed(`${DRIVE}?pageSize=${CHECK_FILES}&fields=files(id,name,mimeType)&supportsAllDrives=true&includeItemsFromAllDrives=true&q=${encodeURIComponent('trashed=false')}`)).json();
    const all = list.files ?? [];
    const files = all.map((f) => ({ name: String(f.name ?? '').slice(0, CHECK_NAME), mimeType: String(f.mimeType ?? '') }));
    const sheet = all.find((f) => f.mimeType === SHEET_MIME);
    let firstSheet = null;
    if (sheet) {
      const id = checkId(sheet.id);
      const meta = await (await authed(`${SHEETS}/${id}?fields=sheets.properties.title`)).json();
      const tabs = (meta.sheets ?? []).map((x) => String(x.properties?.title ?? '').slice(0, CHECK_NAME)).slice(0, CHECK_TABS);
      const tab = (meta.sheets ?? [])[0]?.properties?.title;
      let headers = [];
      if (tab) {
        const j = await (await authed(`${SHEETS}/${id}/values/${encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'!1:1`)}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`)).json();
        // سطر أول ممكن يكون بيانات (مش عناوين): نقص الأعمدة والخلية ونقنّع الأرقام الطويلة (هواتف)
        headers = (j.values?.[0] ?? []).slice(0, CHECK_COLS).map((c) => String(c ?? '').replace(/\d{6,}/g, '••••').slice(0, CHECK_CELL));
      }
      firstSheet = { name: String(sheet.name ?? '').slice(0, CHECK_NAME), tabs, tab: tab ? String(tab).slice(0, CHECK_NAME) : null, headers };
    }
    return { files, firstSheet };
  }

  const authed = async (url) => call(url, { headers: { authorization: `Bearer ${await token()}` } });
  const checkId = (id) => {
    if (!FILE_ID.test(String(id))) throw err('bad_file_id');
    return String(id);
  };

  return {
    /** بعد تبديل أو إزالة مفتاح حساب جوجل: ننسى التوكن المخزّن (الإزالة لازم توقف القراءة فوراً). */
    invalidate() {
      cached = null;
    },
    /** اسم الملف ونوعه (للتأكد إن الحساب بيشوفه). */
    async meta(fileId) {
      const id = checkId(fileId);
      const res = await authed(`${DRIVE}/${id}?fields=id,name,mimeType,size,modifiedTime&supportsAllDrives=true`);
      return res.json();
    },
    /** فحص القراءة: الملفات اللي الحساب بيشوفها (أسماء وأنواع) + أول شيت: أسماء أوراقه والصف الأول بس (مقصوص ومقنّع الأرقام الطويلة). للمالك بس، ونداء واحد بالمرة. */
    check() {
      checking ??= runCheck().finally(() => (checking = null));
      return checking;
    },
    /** أسماء الأوراق (للشيت) أو null (ملف نصي). */
    async tabs(fileId) {
      const m = await this.meta(fileId);
      if (m.mimeType !== SHEET_MIME) return null;
      const j = await (await authed(`${SHEETS}/${checkId(fileId)}?fields=sheets.properties.title`)).json();
      return (j.sheets ?? []).map((s) => s.properties.title);
    },
    /** كل صفوف ملف/ورقة كمصفوفة نصوص. xlsx مش مدعوم: لازم يتحوّل لشيت جوجل. */
    async rows(fileId, tab) {
      const m = await this.meta(fileId);
      if (m.mimeType === SHEET_MIME) {
        if (!tab) throw err('tab_required');
        const j = await (await authed(`${SHEETS}/${checkId(fileId)}/values/${encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'`)}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`)).json();
        return (j.values ?? []).map((r) => r.map((c) => String(c ?? '')));
      }
      if (/spreadsheetml|ms-excel/.test(m.mimeType)) throw err('xlsx_unsupported');
      if (!/^(text\/csv|text\/plain|application\/csv)/.test(m.mimeType)) throw err('unsupported_type');
      if (Number(m.size) > MAX_BYTES) throw err('file_too_big');
      const text = await (await authed(`${DRIVE}/${checkId(fileId)}?alt=media&supportsAllDrives=true`)).text();
      if (text.length > MAX_BYTES) throw err('file_too_big');
      return parseCsv(text);
    },
  };
}
