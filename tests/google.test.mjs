// موصّل جوجل: حساب خدمة بتوقيع حقيقي (مفتاح مولّد للفحص بس)، توكن بيتخزّن، قراءة CSV وشيت، رفض xlsx. بدون شبكة (fetch محقون).
import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { parseCsv } from '../server/csv.mjs';
import { createGoogle, fileIdOf } from '../server/google.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ type: 'service_account', client_email: 'reader@proj.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() });
const vault = { get: async (n) => (n === 'google.serviceAccount' ? SA : null) };
const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });
const text = (t) => ({ ok: true, status: 200, json: async () => ({}), text: async () => t });

describe('parseCsv', () => {
  it('اقتباس، فاصلة وسطر جديد داخل الاقتباس، BOM، CRLF، وسطر أخير بدون نهاية', () => {
    expect(parseCsv('﻿a,b\r\n"x,1","he said ""hi""\nok"\r\nlast,')).toEqual([['a', 'b'], ['x,1', 'he said "hi"\nok'], ['last', '']]);
  });
});

describe('fileIdOf', () => {
  it('من رابط شيت أو درايف أو المعرّف نفسه؛ غير هيك null', () => {
    const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
    expect(fileIdOf(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`)).toBe(id);
    expect(fileIdOf(`https://drive.google.com/file/d/${id}/view`)).toBe(id);
    expect(fileIdOf(`https://drive.google.com/open?id=${id}`)).toBe(id);
    expect(fileIdOf(id)).toBe(id);
    expect(fileIdOf('https://evil.example/d/' + id)).toBeNull();
    expect(fileIdOf('not an id!')).toBeNull();
  });
});

describe('createGoogle', () => {
  const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  it('توكن بتوقيع RS256 صحيح بإذن قراءة بس، بيتخزّن، والملف النصي بينقرا', async () => {
    const calls = [];
    let assertion = '';
    const fetchImpl = async (url, opts = {}) => {
      calls.push(String(url));
      if (String(url).startsWith('https://oauth2.googleapis.com/token')) {
        assertion = new URLSearchParams(opts.body).get('assertion');
        return json({ access_token: 'tok1', expires_in: 3600 });
      }
      expect(opts.headers.authorization).toBe('Bearer tok1');
      if (String(url).includes('alt=media')) return text('code,url\nV1,https://youtu.be/dQw4w9WgXcQ\n');
      return json({ id: ID, name: 'reg.csv', mimeType: 'text/csv', size: '30' });
    };
    const g = createGoogle({ vault, fetchImpl });
    expect(await g.rows(ID)).toEqual([['code', 'url'], ['V1', 'https://youtu.be/dQw4w9WgXcQ']]);
    await g.rows(ID);
    expect(calls.filter((u) => u.includes('oauth2')).length).toBe(1); // التوكن انخزّن
    const [h, c, sig] = assertion.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url'))).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(c, 'base64url'));
    expect(claims.iss).toBe('reader@proj.iam.gserviceaccount.com');
    expect(claims.scope).toBe('https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/spreadsheets.readonly');
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, 'base64url'))).toBe(true);
  });
  it('الورقة بتتقتبس A1 (اسم عربي بمسافة وفاصلة عالية)، نوع الملف غير مدعوم بسبب واضح، وإزالة المفتاح بتنسّي التوكن', async () => {
    const urls = [];
    let tokens = 0;
    let mime = 'application/vnd.google-apps.spreadsheet';
    const fetchImpl = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('oauth2')) return json({ access_token: `t${++tokens}`, expires_in: 3600 });
      if (u.includes('/values/')) return json({ values: [['a']] });
      return json({ id: ID, mimeType: mime, size: '10' });
    };
    const g = createGoogle({ vault, fetchImpl });
    await g.rows(ID, "بحث المنتجات 'جديد'");
    expect(decodeURIComponent(urls.find((x) => x.includes('/values/')).split('/values/')[1].split('?')[0])).toBe("'بحث المنتجات ''جديد'''");
    mime = 'application/vnd.google-apps.document';
    await expect(g.rows(ID)).rejects.toMatchObject({ code: 'unsupported_type' });
    g.invalidate();
    await g.meta(ID);
    expect(tokens).toBe(2); // بعد invalidate بيطلب توكن جديد
    // طلبات متوازية بتشارك توكن واحد
    const g2 = createGoogle({ vault, fetchImpl });
    await Promise.all([g2.meta(ID), g2.meta(ID), g2.meta(ID)]);
    expect(tokens).toBe(3);
  });

  it('شيت جوجل: أسماء الأوراق وصفوف ورقة؛ xlsx وملف ممنوع ومفتاح ناقص بأخطاء واضحة', async () => {
    const fetchImpl = async (url) => {
      const u = String(url);
      if (u.includes('oauth2')) return json({ access_token: 't', expires_in: 3600 });
      if (u.includes('sheets.googleapis.com') && u.includes('/values/')) return json({ values: [['a', 'b'], ['1']] });
      if (u.includes('sheets.googleapis.com')) return json({ sheets: [{ properties: { title: 'تيمو' } }, { properties: { title: 'بحث' } }] });
      if (u.includes('NOACCESS')) return json({}, 403);
      return json({ id: ID, mimeType: u.includes('XLSX') ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/vnd.google-apps.spreadsheet', size: '10' });
    };
    const g = createGoogle({ vault, fetchImpl });
    expect(await g.tabs(ID)).toEqual(['تيمو', 'بحث']);
    expect(await g.rows(ID, 'تيمو')).toEqual([['a', 'b'], ['1']]);
    await expect(g.rows(ID)).rejects.toMatchObject({ code: 'tab_required' });
    await expect(createGoogle({ vault, fetchImpl }).rows('XLSX0123456789abcdef')).rejects.toMatchObject({ code: 'xlsx_unsupported' });
    await expect(createGoogle({ vault, fetchImpl }).rows('NOACCESS0123456789')).rejects.toMatchObject({ code: 'google_denied' });
    await expect(createGoogle({ vault: { get: async () => null }, fetchImpl }).rows(ID)).rejects.toMatchObject({ code: 'google_key_missing' });
    await expect(g.meta('../etc/passwd')).rejects.toMatchObject({ code: 'bad_file_id' });
  });

  it('فحص القراءة: الملفات المرئية + أول شيت (أوراقه وسطر العناوين بس)، والاقتباس A1 للورقة', async () => {
    const urls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'tok', expires_in: 3600 });
      if (u.startsWith('https://www.googleapis.com/drive/v3/files?')) return json({ files: [{ id: 'F1', name: 'مجلد', mimeType: 'application/vnd.google-apps.folder' }, { id: ID, name: 'سجل', mimeType: 'application/vnd.google-apps.spreadsheet' }] });
      if (u.includes(`/drive/v3/files/${ID}?`)) return json({ id: ID, name: 'سجل', mimeType: 'application/vnd.google-apps.spreadsheet' });
      if (u.includes('?fields=sheets.properties.title')) return json({ sheets: [{ properties: { title: "ورقة 'أولى'" } }] });
      if (u.includes('/values/')) return json({ values: [['الكود', 'المنتج', 'x'.repeat(200)]] });
      throw new Error('unexpected ' + u);
    };
    const r = await createGoogle({ vault, fetchImpl }).check();
    expect(r.files.map((f) => f.name)).toEqual(['مجلد', 'سجل']);
    expect(JSON.stringify(r)).not.toContain('"id"'); // معرّفات الملفات ما بترجع
    expect(r.firstSheet).toMatchObject({ name: 'سجل', tabs: ["ورقة 'أولى'"], tab: "ورقة 'أولى'" });
    expect(r.firstSheet.headers.slice(0, 2)).toEqual(['الكود', 'المنتج']);
    expect(r.firstSheet.headers[2].length).toBe(40);
    expect(decodeURIComponent(urls.find((u) => u.includes('/values/')))).toContain("/values/'ورقة ''أولى'''!1:1");
  });
  it('فحص القراءة بدون ملفات: قائمة فاضية وبدون شيت؛ ومفتاح ناقص: خطأ واضح', async () => {
    const fetchImpl = async (url) => (String(url).startsWith('https://oauth2') ? json({ access_token: 't', expires_in: 3600 }) : json({ files: [] }));
    expect(await createGoogle({ vault, fetchImpl }).check()).toEqual({ files: [], firstSheet: null });
    const denied = async (url) => (String(url).startsWith('https://oauth2') ? json({ access_token: 't', expires_in: 3600 }) : json({}, 403));
    await expect(createGoogle({ vault, fetchImpl: denied }).check()).rejects.toMatchObject({ code: 'google_denied' });
    await expect(createGoogle({ vault: { get: async () => null }, fetchImpl }).check()).rejects.toMatchObject({ code: 'google_key_missing' });
  });

  it('فحص القراءة: الصف الأول بقناع للأرقام الطويلة، أعمدة محدودة، ونداء واحد بالمرة', async () => {
    let lists = 0;
    const fetchImpl = async (url) => {
      const u = String(url);
      if (u.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'tok', expires_in: 3600 });
      if (u.startsWith('https://www.googleapis.com/drive/v3/files?')) {
        lists++;
        await new Promise((r) => setTimeout(r, 20));
        return json({ files: [{ id: ID, name: 'سجل', mimeType: 'application/vnd.google-apps.spreadsheet' }] });
      }
      if (u.includes('?fields=sheets.properties.title')) return json({ sheets: [{ properties: { title: 'A' } }] });
      if (u.includes('/values/')) return json({ values: [['ahmad', '0791234567', ...Array.from({ length: 40 }, (_, i) => `c${i}`)]] });
      throw new Error('unexpected ' + u);
    };
    const g = createGoogle({ vault, fetchImpl });
    const [a, b] = await Promise.all([g.check(), g.check()]);
    expect(lists).toBe(1);
    expect(a).toEqual(b);
    expect(a.firstSheet.headers).toHaveLength(15);
    expect(a.firstSheet.headers.slice(0, 2)).toEqual(['ahmad', '••••']);
  });
});
