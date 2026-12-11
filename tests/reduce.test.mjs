// القفل الأول: جدول عناوين بكل الأشكال لازم ينختزل للمعرّف الصحيح بكل حالة.
import { describe, expect, it } from 'vitest';
import { reduceUrl, resolveShort } from '../server/reduce.mjs';

const YT = 'dQw4w9WgXcQ';
const same = (platform, id, urls) => {
  for (const url of urls) {
    const r = reduceUrl(url);
    expect({ url, platform: r.platform, id: r.id }).toEqual({ url, platform, id });
  }
};

describe('reduceUrl — يوتيوب: كل الأشكال لنفس المعرّف', () => {
  it('watch / youtu.be / shorts / embed / live / m / music / مع تتبّع ووقت', () => {
    same('youtube', YT, [
      `https://www.youtube.com/watch?v=${YT}`,
      `youtube.com/watch?v=${YT}&t=42s`,
      `https://m.youtube.com/watch?v=${YT}&feature=share`,
      `https://youtu.be/${YT}`,
      `https://youtu.be/${YT}?si=abcDEF123&t=10`,
      `https://www.youtube.com/shorts/${YT}`,
      `https://www.youtube.com/shorts/${YT}?feature=share`,
      `https://www.youtube.com/embed/${YT}`,
      `https://www.youtube-nocookie.com/embed/${YT}`,
      `https://www.youtube.com/live/${YT}`,
      `https://music.youtube.com/watch?v=${YT}&list=RDAMVM${YT}`,
      `HTTPS://WWW.YOUTUBE.COM/watch?v=${YT}`,
      `  https://youtu.be/${YT}  `,
    ]);
    expect(reduceUrl(`https://youtu.be/${YT}`).canonical).toBe(`https://www.youtube.com/watch?v=${YT}`);
  });
  it('معرّف غلط أو مسار بدون فيديو: bad_url', () => {
    for (const u of ['https://www.youtube.com/', 'https://www.youtube.com/watch?v=short', 'https://youtu.be/', 'https://www.youtube.com/@somechannel']) expect(reduceUrl(u)).toEqual({ error: 'bad_url' });
  });
  it('قناة بالعنوان بتنقرأ كحساب', () => {
    expect(reduceUrl(`https://www.youtube.com/@Some.Channel/watch?v=${YT}`).error).toBe('bad_url'); // مش شكل فيديو
  });
});

describe('reduceUrl — تيك توك', () => {
  it('الشكل الطويل والقديم والتضمين، ومع الحساب', () => {
    const id = '7234567890123456789';
    same('tiktok', id, [`https://www.tiktok.com/@some.user/video/${id}`, `https://www.tiktok.com/@some.user/video/${id}?is_from_webapp=1&sender_device=pc&_r=1`, `https://m.tiktok.com/v/${id}.html`, `https://www.tiktok.com/embed/v2/${id}`, `tiktok.com/@SOME.User/video/${id}/`]);
    expect(reduceUrl(`https://www.tiktok.com/@Some.User/video/${id}`).handle).toBe('some.user');
  });
  it('الروابط القصيرة بتحتاج حلّ', () => {
    for (const u of ['https://vm.tiktok.com/ZMabc123/', 'https://vt.tiktok.com/ZSxyz/', 'https://www.tiktok.com/t/ZTabc/']) expect(reduceUrl(u).needsResolve).toBe(true);
  });
});

describe('reduceUrl — إنستغرام وفيسبوك وX وسناب', () => {
  it('إنستغرام: reel / p / tv / مع الحساب / reels', () => {
    same('instagram', 'C1abcDEF234', ['https://www.instagram.com/reel/C1abcDEF234/', 'https://instagram.com/reel/C1abcDEF234?igsh=xyz', 'https://www.instagram.com/p/C1abcDEF234/', 'https://www.instagram.com/some.user/reel/C1abcDEF234/', 'https://www.instagram.com/reels/C1abcDEF234/', 'https://www.instagram.com/tv/C1abcDEF234/', 'https://instagr.am/p/C1abcDEF234/']);
    expect(reduceUrl('https://www.instagram.com/Some.User/reel/C1abcDEF234/').handle).toBe('some.user');
    expect(reduceUrl('https://www.instagram.com/reel/C1abcDEF234/').handle).toBeNull();
    expect(reduceUrl('https://www.instagram.com/share/reel/BAhxyz/').needsResolve).toBe(true);
  });
  it('فيسبوك: watch / reel / videos / video.php', () => {
    const id = '1234567890123';
    same('facebook', id, [`https://www.facebook.com/watch/?v=${id}`, `https://m.facebook.com/watch?v=${id}&mibextid=abc`, `https://www.facebook.com/reel/${id}`, `https://www.facebook.com/SomePage/videos/${id}/`, `https://www.facebook.com/SomePage/videos/some-title/${id}/`, `https://www.facebook.com/video.php?v=${id}`]);
    expect(reduceUrl(`https://www.facebook.com/SomePage/videos/${id}/`).handle).toBe('somepage');
    expect(reduceUrl('https://fb.watch/abcDEF/').needsResolve).toBe(true);
    expect(reduceUrl('https://www.facebook.com/share/v/1AbCdE/').needsResolve).toBe(true);
  });
  it('X وتويتر وسناب سبوتلايت', () => {
    same('x', '1700000000000000000', ['https://x.com/someone/status/1700000000000000000', 'https://twitter.com/someone/status/1700000000000000000?s=20&t=abc', 'https://mobile.twitter.com/someone/status/1700000000000000000/video/1', 'https://x.com/i/status/1700000000000000000']);
    expect(reduceUrl('https://x.com/Someone/status/1700000000000000000').handle).toBe('someone');
    expect(reduceUrl('https://x.com/i/status/1700000000000000000').handle).toBeNull();
    same('snapchat', 'W7_EDlXWTBiXAEEniNoMPwAAYZmtlam5oc2hxAZMAAAABAZMAAAAA', ['https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYZmtlam5oc2hxAZMAAAABAZMAAAAA']);
    expect(reduceUrl('https://t.co/abc123').needsResolve).toBe(true);
  });
});

describe('reduceUrl — بدون معرّف: العنوان المنظَّف', () => {
  it('web: بدون تتبّع، حروف صغيرة للمضيف، وسائط مرتبة، بدون شظية وشرطة أخيرة', () => {
    const a = reduceUrl('https://Example.COM/videos/clip.mp4?utm_source=x&b=2&a=1&fbclid=zzz#t=5');
    const b = reduceUrl('http://example.com/videos/clip.mp4/?a=1&b=2');
    expect(a.platform).toBe('web');
    expect(a.id).toBeNull();
    expect(a.canonical).toBe('https://example.com/videos/clip.mp4?a=1&b=2');
    expect(reduceUrl('https://www.example.com/videos/clip.mp4?b=2&a=1').canonical).toBe(a.canonical);
    expect(b.canonical).toBe('https://example.com/videos/clip.mp4?a=1&b=2'); // http وبدون www نفس الصفحة
  });
});

describe('reduceUrl — مرفوض', () => {
  it('غير http، IP، localhost، فاضي، طويل، فيه مسافات، بيانات دخول بالعنوان', () => {
    for (const u of ['', '   ', 'javascript:alert(1)', 'ftp://example.com/a', 'http://127.0.0.1/a', 'http://10.0.0.5/x', 'https://localhost/a', 'https://[::1]/a', 'https://intranet/a', 'https://a.local/x', 'https://exa mple.com', `https://example.com/${'a'.repeat(2100)}`, 'not a url']) {
      expect(reduceUrl(u), u).toEqual({ error: 'bad_url' });
    }
    // بيانات الدخول بتنشال، والمعرّف بيبقى
    expect(reduceUrl(`https://user:pw@youtu.be/${YT}`).id).toBe(YT);
  });
});

describe('resolveShort — تحويلات يدوية بقائمة مضيفين مسموحة', () => {
  const resp = (status, location) => ({ status, headers: { get: (k) => (k === 'location' ? location : null) }, body: { cancel: async () => {} } });
  it('بيتبع التحويل لحد معرّف', async () => {
    const calls = [];
    const f = async (url) => {
      calls.push(url);
      return resp(301, 'https://www.tiktok.com/@u/video/7234567890123456789?_r=1');
    };
    const r = await resolveShort('https://vm.tiktok.com/ZMabc/', f);
    expect([r.platform, r.id]).toEqual(['tiktok', '7234567890123456789']);
    expect(calls).toEqual(['https://vm.tiktok.com/ZMabc/']);
  });
  it('تحويل لمضيف مش مسموح (SSRF) أو لـ IP داخلي: unresolved وما بيروح له', async () => {
    const calls = [];
    const evil = async (url) => (calls.push(url), resp(302, 'http://169.254.169.254/latest/meta-data'));
    expect(await resolveShort('https://vm.tiktok.com/ZMabc/', evil)).toEqual({ error: 'unresolved' });
    const evil2 = async (url) => (calls.push(url), resp(302, 'https://evil.example/x'));
    expect(await resolveShort('https://fb.watch/abc/', evil2)).toEqual({ error: 'unresolved' });
    expect(calls.every((c) => /vm\.tiktok\.com|fb\.watch/.test(c))).toBe(true);
  });
  it('حلقة تحويلات، رد بدون location، خطأ شبكة، رابط مش قصير من مضيف غريب: unresolved', async () => {
    expect(await resolveShort('https://vm.tiktok.com/a/', async () => resp(302, 'https://vm.tiktok.com/b/'))).toEqual({ error: 'unresolved' });
    expect(await resolveShort('https://vm.tiktok.com/a/', async () => resp(200, null))).toEqual({ error: 'unresolved' });
    expect(await resolveShort('https://vm.tiktok.com/a/', async () => { throw new Error('net'); })).toEqual({ error: 'unresolved' });
    expect(await resolveShort('https://evil.example/a', async () => resp(302, 'https://x.com/a/status/1700000000000000000'))).toEqual({ error: 'unresolved' });
  });
});

describe('reduceUrl — حالات الكسر اللي لقاها المراجعون', () => {
  it('ترميز % مكسور: رفض عادي، مش استثناء', () => {
    for (const u of ['https://youtube.com/%E0%A4%A', 'https://www.tiktok.com/@%/video/123456', 'https://youtube.com/watch%ZZ']) {
      expect(reduceUrl(u), u).toEqual({ error: 'bad_url' });
    }
    expect(() => reduceUrl('https://www.tiktok.com/@%/video/123456')).not.toThrow();
  });
  it('أي نطاق فرعي لمنصة معروفة بيرجع للمنصة (ما بيهرب لـ web)', () => {
    expect(reduceUrl('https://mbasic.facebook.com/watch/?v=1234567')).toMatchObject({ platform: 'facebook', id: '1234567' });
    expect(reduceUrl('https://www.m.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({ platform: 'youtube', id: 'dQw4w9WgXcQ' });
    expect(reduceUrl('https://en-gb.facebook.com/reel/7654321')).toMatchObject({ platform: 'facebook', id: '7654321' });
  });
  it('الشكل المختزل بيرجع نفس المعرّف لما يتلصق ثانية (كل المنصات)', () => {
    for (const u of ['https://youtu.be/dQw4w9WgXcQ', 'https://www.tiktok.com/@a/video/7300000000000000001', 'https://www.instagram.com/u/reel/Cabc12345/', 'https://www.facebook.com/watch/?v=1234567', 'https://twitter.com/u/status/1700000000000000000', 'https://www.snapchat.com/spotlight/AbCdEf12345']) {
      const a = reduceUrl(u);
      const b = reduceUrl(a.canonical);
      expect([b.platform, b.id], u).toEqual([a.platform, a.id]);
    }
    expect(reduceUrl('https://www.tiktok.com/@a/photo/7300000000000000009')).toMatchObject({ id: '7300000000000000009', handle: 'a' });
  });
  it('حسابات بتبدأ بـ _ أو نقطة مقبولة؛ وفيسبوك ما بيعتبر watch/groups حساب', () => {
    expect(reduceUrl('https://www.tiktok.com/@_user/video/7300000000000000001').handle).toBe('_user');
    expect(reduceUrl('https://www.facebook.com/watch/videos/1234567').handle).toBeNull();
    expect(reduceUrl('https://www.facebook.com/groups/99/videos/1234567').handle).toBeNull();
    expect(reduceUrl('https://www.facebook.com/somepage/videos/1234567').handle).toBe('somepage');
  });
  it('إنستغرام: reels/audio مش فيديو؛ الرمز بعد reel أو بعد اسم الحساب بس', () => {
    expect(reduceUrl('https://www.instagram.com/reels/audio/1234567890123/')).toEqual({ error: 'bad_url' });
    expect(reduceUrl('https://www.instagram.com/p/Cabc12345/')).toMatchObject({ id: 'Cabc12345', handle: null });
  });
  it('web: t وs وref ما بتنشال (ممكن تكون هوية الصفحة)، #/مسار بيبقى', () => {
    expect(reduceUrl('https://forum.example.com/viewtopic.php?t=1').canonical).not.toBe(reduceUrl('https://forum.example.com/viewtopic.php?t=2').canonical);
    expect(reduceUrl('https://app.example.com/#/video/1').canonical).not.toBe(reduceUrl('https://app.example.com/#/video/2').canonical);
  });
  it('روابط مختصرة جديدة: fb.me وسناب /t/ بتنحلّ', () => {
    expect(reduceUrl('https://fb.me/abc')).toMatchObject({ needsResolve: true });
    expect(reduceUrl('https://www.snapchat.com/t/AbCdEf')).toMatchObject({ needsResolve: true });
  });
  it('الحل: منفذ غير افتراضي مرفوض بدون أي طلب', async () => {
    let called = 0;
    const resp = (status, location) => ({ status, headers: { get: () => location }, body: { cancel: async () => {} } });
    const f = async () => (called++, resp(302, 'https://www.tiktok.com/@a/video/7300000000000000001'));
    expect(await resolveShort('https://vm.tiktok.com:6379/x', f)).toEqual({ error: 'unresolved' });
    expect(called).toBe(0);
  });
});
