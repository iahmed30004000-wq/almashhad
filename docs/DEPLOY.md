# نشر «المشهد» بكولوفاي (المرحلة 3 و4) — خطوات لأحمد

**الخلاصة بـ8 سطور**
1. قاعدة البيانات: **PostgreSQL 16** حاوية خاصة (مش SQLite)، مجلدها الدائم `mashhad-db` (جاهزة بملف `deploy/docker-compose.prod.yml`).
2. ثلاث حاويات بنفس الملف: `app` (الموقع، منفذ 3000) · `db` (القاعدة) · `backup` (النسخ الليلي).
3. متغيّرات `app` (بالأسماء بس): `DATABASE_URL` · `AUTH_SECRET` · `NODE_ENV` · `TRUST_PROXY` · `TZ`. كولوفاي بتولّد كلمة سر القاعدة والسر (`SERVICE_PASSWORD_POSTGRES` و`SERVICE_PASSWORD_64_AUTH`) لحالها: **ما حدا بيكتب سر**.
4. الجداول بتنعمل لحالها أول تشغيل (ترحيلات). بدون `DATABASE_URL` و`AUTH_SECRET` الموقع **ما بيشتغل** (مقصود).
5. حساب أحمد: أحمد بنفسه، من «Terminal» حاوية `app` بكولوفاي: `node server/cli.mjs owner:set <إيميله>`، ويكتب كلمة السر (12 حرف على الأقل، بتنكتب وما بتظهر) مرتين.
6. النسخ: حاوية `backup`، كل ليلة 3 فجراً بتوقيت عمّان، بتحتفظ بـ14 يوم بمجلد `mashhad-backups` (على نفس السيرفر؛ نسخة خارج السيرفر لسا قرار).
7. الفحص: `https://mashhad.zakiai.io/api/health` لازم يرجّع `"db":"up"`.
8. بعد النشر الموقع بيصير **مقفول** (صفحة دخول) بدل ما هو مفتوح هلق.

## الخطوات سطر سطر
1. **كولوفاي ← المشروع ← New Resource ← Docker Compose** (من مستودع `iahmed30004000-wq/almashhad`، الفرع `main`).
2. **Base Directory:** `/` · **Docker Compose Location:** `/deploy/docker-compose.prod.yml`.
3. **الدومين:** بخدمة `app` اكتب `mashhad.zakiai.io` (https). المنفذ 3000.
4. **المتغيّرات:** ما بتضيف شي بإيدك. افتح تبويب Environment Variables وتأكد إنه ظاهر `SERVICE_PASSWORD_POSTGRES` و`SERVICE_PASSWORD_64_AUTH` (كولوفاي بتولّدهم). الباقي (`NODE_ENV` و`TRUST_PROXY` و`TZ` وساعة النسخ) مكتوب بالملف.
5. اضغط **Deploy**. استنّى ما تصير `db` سليمة ثم `app` و`backup`.
6. افتح `https://mashhad.zakiai.io/api/health` ← `{"status":"ok", … "db":"up"}`. إذا طلع `503` أو `degraded` فالموقع ما وصل للقاعدة: شوف سجل `app`.
7. **أول دخول:** Terminal حاوية `app` ← `node server/cli.mjs owner:set إيميلك` ← كلمة السر مرتين. تطلع «انعمل حساب المالك».
8. افتح `https://mashhad.zakiai.io` ← صفحة الدخول ← إيميلك وكلمة السر ← بتفتح المشهد. بدرج الإعدادات (⚙️) بتشوف «تسجيل الخروج» و«إعدادات النظام».
9. **تأكد من النسخ:** Terminal حاوية `backup` ← `ls -l /backups` لازم يظهر ملف `mashhad-…dump` و`last-backup.txt`.
10. **استرجاع واحد (مطلوب بتعريف الإنجاز)** من Terminal حاوية `backup` (القاعدة التجريبية فيها `scratch` بالاسم، فما بيمسح الحية):
```bash
sh /app/backup.sh
psql "${DATABASE_URL%/*}/postgres" -c 'CREATE DATABASE mashhad_scratch'
sh /app/restore.sh "$(ls -t /backups/mashhad-*.dump | head -n1)" "${DATABASE_URL%/*}/mashhad_scratch"
psql "${DATABASE_URL%/*}/mashhad_scratch" -Atc 'SELECT count(*) FROM users'
psql "${DATABASE_URL%/*}/postgres" -c 'DROP DATABASE mashhad_scratch'
```
   لازم الرقم الأخير `1`. اكتب سطر بجدول «سجل الاسترجاع» بـ`docs/BACKUP.md` (التاريخ، «السيرفر الحقيقي»، النتيجة).

## اللي ما انجرّب (بصراحة)
- ملف الـCompose انفحص بالـCI (صالح، والصورة بتشتغل وبتدخل وبتنسخ وبترجّع)، بس **ما انجرّب على كولوفاي نفسه**. إذا كولوفاي ما لقت المسار أو `build` ما اشتغل، المسار المتوقع `/deploy/docker-compose.prod.yml` والبناء من جذر المستودع.
- ما انجرّب الإدخال المخفي لكلمة السر بطرفية كولوفاي. إذا ما اشتغل، الأمر بيقبل كلمة السر من الإدخال: `printf '%s\n' 'كلمة السر' | node server/cli.mjs owner:set <إيميل>` (بتبقى بسجل الطرفية، فغيّرها بعدين بنفس الأمر).
- النسخ على نفس السيرفر: بيحمي من خطأ ترحيل أو حذف، **مش** من ضياع السيرفر.

## لو صار مشكلة
- الموقع ما بيشتغل ورسالة `ما قدرت أشغّل`: ناقص `DATABASE_URL` أو `AUTH_SECRET` (أو أقل من 32 حرف).
- نسيت كلمة السر: نفس أمر `owner:set` (بيقفل كل الجلسات القديمة).
- محاولات كتير غلط: 429، استنّى 15 دقيقة (أو غيّر الحد من «إعدادات النظام»).
