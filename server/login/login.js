// صفحة الدخول: بتبعت الإيميل وكلمة السر لنفس العنوان وبتفتح المشهد. بدون أي طلب لبرّا.
(() => {
  const f = document.getElementById('f');
  const msg = document.getElementById('msg');
  const go = document.getElementById('go');
  const TEXT = { empty: 'اكتب الإيميل وكلمة السر', bad: 'الإيميل أو كلمة السر مش صحيحين', throttled: 'محاولات كتير. استنّى شوي وجرّب كمان مرة', net: 'ما قدرت أوصل للخادم، جرّب كمان مرة', server: 'صار خطأ عند الخادم، جرّب بعد شوي' };
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    msg.textContent = '';
    const email = f.elements.email.value.trim();
    const password = f.elements.password.value;
    if (!email || !password) {
      msg.textContent = TEXT.empty;
      return;
    }
    go.disabled = true;
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), credentials: 'same-origin' });
      if (r.ok) {
        location.replace('/');
        return;
      }
      msg.textContent = r.status === 429 ? TEXT.throttled : r.status >= 500 ? TEXT.server : TEXT.bad;
    } catch {
      msg.textContent = TEXT.net;
    }
    go.disabled = false;
    f.elements.password.value = '';
  });
})();
