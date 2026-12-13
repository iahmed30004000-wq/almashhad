# تطبيق جوال «المشهد» (Flutter)

> **مش مفحوص على جوال حقيقي.** الـCI بيحلّل وبيشغّل الاختبارات وبيبني APK تجريبي، بس ما حدا جرّبه على جهاز. لحد ما أحمد يجرّبه، كل مرحلة بتنكتب هيك.

تطبيق منفصل عن الموقع، عربي من اليمين لليسار، وشغله كله من السيرفر الموجود (`/api`) وبنفس تسجيل الدخول. ما إله باب خاص فيه.

## المراحل (مرحلة لكل طلب)

| المرحلة | الحالة |
|---|---|
| 1. الهيكل وتسجيل الدخول والتنقّل | **هاي** — شاشة دخول، جلسة مشفّرة على الجوال، 5 أماكن بالشريط، «حسابي» |
| 2. الكون ← المنتج ← المكتبة ← العصبون | لسا |
| 3. لوحة الشغل | لسا |
| 4. بنك القطع | لسا |
| 5. المجمّع: الأعداد ورقم الفيديو | لسا |
| 6. حالة التنزيل و«ما نزلوا» | لسا |
| 7. الحكم: ذهبية ومسكّرة | لسا |

## كلمات وألوان الموقع، مش مكتوبة باليد

- `lib/src/i18n/strings.g.dart`: كل نص عادي بـ`src/i18n/ar.ts` + نصوص صفحة الدخول (`server/login/`). الاسم هو المسار: `board.title` ← `S.boardTitle`.
- `lib/src/theme/palette.g.dart`: ألوان `:root` بـ`src/styles/base.css`.
- بيتولّدوا بـ`node --experimental-strip-types scripts/build-flutter-generated.mjs` (و`--check` بيفشل لو ملف قديم). `tests/flutter-generated.test.mjs` والـCI والاختبار `test/hygiene_test.dart` بيفشلوا لو الملف المحفوظ غير الناتج.
- ممنوع عربي مكتوب باليد بـ`lib/` (إلا بالمولّد): كلمة جديدة بتنزاد بـ`src/i18n/ar.ts` (قسم `phone`) وبيعاد التوليد. الاختبار نفسه بيمنع لون أو عنوان أو باب `/api` ما هو معروف.

## الدخول والجلسة

- `POST /api/login` بجسم JSON وترويسة `Origin` = عنوان الموقع (السيرفر ما بيقبل الكتابة إلا من نفس الأصل).
- الكوكي (`__Host-mashhad_session`) بينحفظ مشفّر (`flutter_secure_storage`، المفتاح بـAndroid Keystore). ما في نسخ احتياطي ولا http.
- عند البدء: `GET /api/me`. 401 ← شاشة الدخول. ما في إنترنت ومعك جلسة محفوظة ← بيفتح ويقول «ما في اتصال» مع زر «جرّب كمان مرة» بـ«حسابي».
- الخروج: `POST /api/logout` ثم بينمسح كل شي من الجوال.
- العنوان: `https://mashhad.zakiai.io`، وبيتغيّر وقت البناء بـ`--dart-define=MASHHAD_ORIGIN=https://…` (https بس).

## الأوامر

```bash
cd flutter_app
flutter pub get --enforce-lockfile
flutter analyze --fatal-infos
flutter test
flutter build apk --debug
```

نسخة Flutter مثبّتة بـ`.github/workflows/flutter.yml` (`FLUTTER_VERSION`). الخط IBM Plex Sans Arabic (رخصة OFL، نفس خط الموقع) منسوخ بـ`assets/fonts` وما بينزّل وقت التشغيل. عناوين الموقع بخط Changa، والتطبيق بيستعمل Plex بوزن ثقيل لأن Changa ما إله ملف TTF بالمستودع.
