// إشعار «بدّه إيد»: مضيف ثابت، بدون مفاتيح ما بيبعت، والخطأ ما بيسرّب التوكن.
import { describe, expect, it } from 'vitest';
import { createNotify } from '../server/notify.mjs';

const vaultOf = (m) => ({ get: async (k) => m[k] ?? null });

describe('notify', () => {
  it('بدون مفاتيح: ما بيبعت ولا بيطلب شي من الشبكة', async () => {
    let calls = 0;
    const n = createNotify({ vault: vaultOf({}), fetchImpl: async () => void calls++ });
    expect(await n.send('x')).toEqual({ sent: false, reason: 'not_configured' });
    expect(calls).toBe(0);
  });
  it('بيبعت نص بس لمضيف تيليجرام الثابت، بدون إعادة توجيه', async () => {
    let seen;
    const n = createNotify({ vault: vaultOf({ 'telegram.botToken': '123456:ABCDEFGHIJKLMNOPQRSTUV', 'telegram.chatId': '-100123' }), siteUrl: 'https://site.example/', fetchImpl: async (url, init) => ((seen = { url, init }), { ok: true }) });
    expect(await n.send('بدّه إيد: مونتاج')).toEqual({ sent: true });
    expect(new URL(seen.url).host).toBe('api.telegram.org');
    expect(seen.init.redirect).toBe('error');
    const body = JSON.parse(seen.init.body);
    expect(body).toMatchObject({ chat_id: '-100123', disable_web_page_preview: true });
    expect(body.text).toBe('بدّه إيد: مونتاج\nhttps://site.example/');
  });
  it('رد غلط من تيليجرام: خطأ بدون التوكن أو الرد', async () => {
    const token = '123456:ABCDEFGHIJKLMNOPQRSTUV';
    const n = createNotify({ vault: vaultOf({ 'telegram.botToken': token, 'telegram.chatId': '5' + '0'.repeat(5) }), fetchImpl: async () => ({ ok: false, status: 401, text: async () => token }) });
    const e = await n.send('x').catch((x) => x);
    expect(e.message).toBe('telegram_401');
    expect(String(e.stack)).not.toContain(token);
  });
});
