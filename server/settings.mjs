// الإعدادات التجارية والتشغيلية: صفوف بجدول settings يغيّرها أحمد من شاشة الإعدادات، والخادم بيقراها وقت الاستخدام
// (بدون نشر). هاد الملف هو المكان الوحيد اللي بتنكتب فيه الأرقام الافتراضية؛ فحص CI (scripts/check-numbers.mjs) بيمنعها من الكود.
import { recordEvent } from './events.mjs';

// sessionOnly: إعدادات الأمان بتتغيّر من جلسة أحمد بس، مش بتوكن وكيل؛ والمدى ضيّق حتى خطأ بالكتابة ما يقفل الدخول ولا يفتحه.
export const DEFS = [
  { key: 'auth.sessionDays', def: 30, min: 1, max: 365, sessionOnly: true }, // مدة جلسة الدخول بالأيام
  { key: 'auth.maxFailsPerIp', def: 8, min: 3, max: 100, sessionOnly: true }, // محاولات دخول فاشلة قبل الإيقاف المؤقت (لكل عنوان)
  { key: 'auth.maxFailsPerEmail', def: 50, min: 3, max: 1000, sessionOnly: true }, // نفس الشي لكل إيميل
  { key: 'auth.windowMinutes', def: 15, min: 1, max: 120, sessionOnly: true }, // نافذة العدّ بالدقايق
  { key: 'jobs.stuckMinutes', def: 20, min: 4, max: 600, sessionOnly: true }, // شغلة شغّالة بلا نبضة هالمدة بالدقايق = «بدّه إيد»
  { key: 'jobs.waitingMinutes', def: 60, min: 5, max: 1440, sessionOnly: true }, // شغلة منتظرة وما حدا أخدها هالمدة: تنبيه لأحمد وبتصير متاحة للدور البديل كمان (غالباً المنفّذ واقف)
  { key: 'bank.targetVideos', def: 200, min: 1, max: 5000, sessionOnly: true }, // هدف الفيديوهات لكل منتج (بيحدّد كم قطعة لازم من كل نوع)
  { key: 'bank.aiSharePct', def: 25, min: 0, max: 100, sessionOnly: true }, // حصة الذكاء الاصطناعي من البنك بالمية (الباقي حقيقي)
  { key: 'bank.flowCreditsPerClip', def: 24, min: 1, max: 1000, sessionOnly: true }, // رصيد فلو للقطة وحدة
  { key: 'bank.flowBatch', def: 8, min: 1, max: 100, sessionOnly: true }, // كم لقطة بشغلة «لقطات» وحدة
  { key: 'bank.seriesSize', def: 10, min: 1, max: 100, sessionOnly: true }, // كم فيديو بالسلسلة (الدفعة) الوحدة للمونتاج
  { key: 'bank.diversityWeight', def: 10, min: 0, max: 100, sessionOnly: true }, // وزن التنويع: كل استخدام سابق للقطعة بينقص من أولويتها بهالقدر
  { key: 'bank.neutralScore', def: 50, min: 0, max: 100, sessionOnly: true }, // درجة القطعة اللي ما انحكم عليها (0-100)
  { key: 'bank.capExplainScene', def: 10, min: 1, max: 1000, sessionOnly: true }, // أقصى استخدام لمشهد شرح بفيديوهات مختلفة
  { key: 'bank.capProductClip', def: 8, min: 1, max: 1000, sessionOnly: true }, // أقصى استخدام للقطة فيديو المنتج
  { key: 'bank.capIntrusive', def: 10, min: 1, max: 1000, sessionOnly: true }, // أقصى استخدام للقطة دخيلة
  { key: 'bank.capEnding', def: 20, min: 1, max: 1000, sessionOnly: true }, // أقصى استخدام للنهاية (افتراض مؤقت بانتظار رقم أحمد)
  { key: 'scenario.maxSimilarityPct', def: 60, min: 1, max: 100, sessionOnly: true }, // أعلى تشابه مسموح بين سيناريو جديد وسيناريو قبله بنفس المنتج (بالمية)
  { key: 'scenario.maxChecks', def: 10, min: 1, max: 100, sessionOnly: true }, // كم مرة بنفحص نص سيناريو لنفس الشغلة قبل ما نوقف
  { key: 'template.minCuts', def: 9, min: 1, max: 100, sessionOnly: true }, // قالب المونتاج: أقل عدد قطعات
  { key: 'template.maxCuts', def: 12, min: 1, max: 100, sessionOnly: true }, // قالب المونتاج: أكتر عدد قطعات
  { key: 'template.minCutMs', def: 2000, min: 200, max: 60000, sessionOnly: true }, // أقصر قطعة بالمونتاج (ميلي ثانية)
  { key: 'template.maxCutMs', def: 3000, min: 200, max: 60000, sessionOnly: true }, // أطول قطعة بالمونتاج (ميلي ثانية)
  { key: 'template.keywords', def: 1, min: 0, max: 10, sessionOnly: true }, // كم كلمة ملوّنة بتطلع بنص المونتاج العربي
  { key: 'golden.maxBatchesWithout', def: 3, min: 1, max: 50, sessionOnly: true }, // كم دفعة محكومة بلا ولا ذهبية قبل ما التخطيط يوقف ويسألك
  { key: 'bank.clipRedoMax', def: 3, min: 0, max: 20, sessionOnly: true }, // كم مرة بتنطلب لقطة فلو بدال اللقطة الراسبة قبل ما نوقف
  { key: 'bank.capCta', def: 20, min: 1, max: 1000, sessionOnly: true }, // أقصى استخدام للـCTA
  { key: 'ready.callsPerMinute', def: 30, min: 1, max: 600, sessionOnly: true }, // حد نداءات باب «جاهز» بالدقيقة لكل مفتاح (العقد: 30)
  { key: 'sync.lookbackDays', def: 14, min: 1, max: 180, sessionOnly: true }, // كم يوم لورا بتسحب نتائج الإعلانات بكل مرة (الأرقام بتنضج بعد أيام فبنعيد سحب الأخيرة)
  { key: 'hub.pullMaxPages', def: 25, min: 1, max: 100, sessionOnly: true }, // أقصى صفحات (200 صف للصفحة) بالسحبة الوحدة لكل باب وبلد؛ لو انقطعت بنكتب «ناقصة»
  { key: 'hub.cardsPerPage', def: 30, min: 5, max: 200, sessionOnly: true }, // كم فيديو بالصفحة الوحدة على شاشة بنك الميديا باير
  { key: 'hub.pullHours', def: 24, min: 0, max: 720, sessionOnly: true }, // كل كم ساعة بنسحب من الميديا باير لحالنا (0 = بس لما أحمد يضغط «اسحب هلق»)
  // الماكينة بتغذّي حالها: كل مفتاح تشغيل 0/1 ومطفي بالبداية؛ أحمد بيشغّلها من الإعدادات بعد ما يتأكد إن الباقي سليم
  { key: 'feed.chain', def: 0, min: 0, max: 1, sessionOnly: true }, // 1 = السلسلة التلقائية: رابط انقبل ← تنزيل ← قص ← تصنيف وتسمية (شغلة وحدة لكل خطوة، ما بتتكرر)
  { key: 'feed.gap', def: 0, min: 0, max: 1, sessionOnly: true }, // 1 = منتج تحت الهدف بالبنك ← شغلات سيناريو وموسيقى تلقائياً
  { key: 'feed.alarm', def: 0, min: 0, max: 1, sessionOnly: true }, // 1 = إنذار اللوحة الفاضية: منتج ناقص وما في شغلة إله على اللوحة، سطر واحد لأحمد
  { key: 'feed.chainBackDays', def: 1, min: 0, max: 365, sessionOnly: true }, // السلسلة بتمشي على الروابط والشغلات اللي انعملت آخر كم يوم بس (0 = ولا شي)، حتى ما يفيض اللوحة برابط قديم
  { key: 'feed.downloadsMax', def: 30, min: 1, max: 500, sessionOnly: true }, // أقصى تنزيلات مفتوحة: فوقه الماكينة ما بتضيف تنزيل (حماية اللوحة من فيض الروابط)
  { key: 'feed.tickMinutes', def: 5, min: 1, max: 60, sessionOnly: true }, // كل كم دقيقة بتشتغل الماكينة (لو أي مفتاح تشغيل مفتوح)
  { key: 'feed.maxPerTick', def: 20, min: 1, max: 200, sessionOnly: true }, // أقصى شغلات بتنحط بالمرة الوحدة
  { key: 'feed.scenarioPerRun', def: 2, min: 0, max: 50, sessionOnly: true }, // كم شغلة سيناريو لكل منتج ناقص بكل دفعة
  { key: 'feed.musicPerRun', def: 1, min: 0, max: 50, sessionOnly: true }, // كم شغلة موسيقى لكل منتج ناقص بكل دفعة
  { key: 'feed.gapHours', def: 6, min: 1, max: 168, sessionOnly: true }, // أقل مدة بين دفعتين تلقائيتين لنفس المنتج (ساعات)
  { key: 'feed.openMax', def: 10, min: 1, max: 200, sessionOnly: true }, // أقصى سيناريو وموسيقى مفتوحين لنفس المنتج: فوقه ما بنضيف
  { key: 'feed.alarmMinutes', def: 30, min: 5, max: 1440, sessionOnly: true }, // منتج ناقص بلا شغلة على اللوحة هالمدة (دقايق) = إنذار واحد لأحمد
  { key: 'hub.cacheSeconds', def: 300, min: 0, max: 3600, sessionOnly: true }, // كم ثانية بنخزّن رد الميديا باير (بنك الفيديو والنتائج) قبل ما نسأل من جديد؛ 0 = كل مرة
];

export function checkValue(def, value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= def.min && value <= def.max;
}

/** ttlMs: كم ثانية نخزّن القراءة بالذاكرة (التغيير من نفس العملية بيبطّلها فوراً؛ من عملية ثانية بيبان بعد المدة). */
export function createSettings({ pool, ttlMs, now = Date.now, defs = DEFS }) {
  const byKey = new Map(defs.map((d) => [d.key, d]));
  let cache = null;
  let at = 0;
  let loading = null; // قراءة واحدة بالطيران: طلبات متزامنة بتنتظرها بدل ما كل وحدة تقرا
  let gen = 0; // بيزيد مع كل كتابة: قراءة بدأت قبلها ما بتخزّن نتيجتها
  async function load() {
    if (cache && now() - at < ttlMs) return cache;
    if (!loading) {
      const mine = gen;
      loading = read(mine).finally(() => {
        loading = null;
      });
    }
    return loading;
  }
  async function read(mine) {
    const rows = (await pool.query('SELECT key, value, changed_by, changed_at FROM settings')).rows;
    const stored = new Map(rows.map((r) => [r.key, r]));
    const m = new Map();
    for (const d of defs) {
      const r = stored.get(d.key);
      // قيمة تالفة أو برّا المدى بالقاعدة ما بتُستعمل: الافتراضي أأمن من قيمة غلط
      const ok = r && checkValue(d, r.value);
      m.set(d.key, { ...d, value: ok ? r.value : d.def, changedBy: ok ? r.changed_by : null, changedAt: ok ? r.changed_at : null });
    }
    if (mine === gen) {
      cache = m;
      at = now();
    }
    return m;
  }
  return {
    def: (key) => byKey.get(key),
    async get(key) {
      const e = (await load()).get(key);
      if (!e) throw new Error(`إعداد غير معروف: ${key}`);
      return e.value;
    },
    async all() {
      return [...(await load()).values()].map(({ key, def, min, max, value, changedBy, changedAt }) => ({ key, value, default: def, min, max, changedBy, changedAt }));
    },
    /** تغيير إعداد + حدث بنفس المعاملة. بيرمي { status, code } لو المفتاح أو القيمة غلط. */
    async set(key, value, actor) {
      const d = byKey.get(key);
      if (!d) throw Object.assign(new Error('unknown_key'), { status: 404 });
      if (!checkValue(d, value)) throw Object.assign(new Error('bad_value'), { status: 422 });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const prev = (await client.query('SELECT value FROM settings WHERE key = $1 FOR UPDATE', [key])).rows[0]?.value ?? d.def;
        if (prev === value && (await client.query('SELECT 1 FROM settings WHERE key = $1', [key])).rowCount) {
          await client.query('ROLLBACK'); // نفس القيمة: ما في كتابة ولا حدث (ما نملّي السجل)
          return;
        }
        await client.query(
          `INSERT INTO settings (key, value, changed_by) VALUES ($1, $2, $3)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, changed_by = EXCLUDED.changed_by, changed_at = now()`,
          [key, JSON.stringify(value), actor],
        );
        await recordEvent(client, { actor, verb: 'setting.update', entity: 'setting', entityId: key, summary: `${prev} → ${value}` });
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
      gen++;
      cache = null;
      loading = null;
    },
  };
}
