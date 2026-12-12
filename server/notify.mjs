// إشعار أحمد: سطر نص قصير على تيليجرام (المفاتيح من الخزنة). بدون مفاتيح = ما بيتبعت شي وبيضل ظاهر على لوحة الشغل.
// المضيف ثابت (api.telegram.org)؛ ما في بيانات زبائن بالنص: نوع الشغلة ومرجعها وسببها بس.
const HOST = 'https://api.telegram.org'; // تقني: عنوان تيليجرام الثابت
const TIMEOUT_MS = 5000; // تقني: مهلة الإرسال
const MAX_TEXT = 500; // تقني: أقصى طول رسالة

export function createNotify({ vault, fetchImpl = fetch, siteUrl = '' }) {
  return {
    async send(line) {
      const [token, chat] = await Promise.all([vault.get('telegram.botToken'), vault.get('telegram.chatId')]);
      if (!token || !chat) return { sent: false, reason: 'not_configured' };
      const text = Array.from(`${line}${siteUrl ? `\n${siteUrl}` : ''}`).slice(0, MAX_TEXT).join(''); // بالحروف الكاملة
      const r = await fetchImpl(`${HOST}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!r.ok) throw new Error(`telegram_${r.status}`); // بدون رد تيليجرام: ممكن يحمل التوكن بالرابط بخطأ
      return { sent: true };
    },
  };
}
