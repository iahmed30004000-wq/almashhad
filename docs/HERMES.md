# لوحة الشغل وربط هيرمز

لوحة شغل وحدة لكل المنفّذين: «المشهد» بيوزّع الشغلات وهيرمز (وClaude) بياخد شغلته وبيسجّل نتيجتها ورابط الدرايف. ما حدا بيكتب بنافذة حدا، ولا بيستنى موافقات.
مصدر التصميم: ورقة v7 (`docs/design/site-v7-other-systems.md` بمستودع الميديا باير، القسمين 2-أ و3).

## كيف بتشتغل
- أنواع الشغل **بيانات** (`server/jobtypes.json`): هيرمز: تنزيل · قص قطع · تصنيف وتسمية · تفريغ · سيناريو · موسيقى؛ Claude: فحص لقطة · لقطات فلو · تعليق صوتي · مونتاج (التفصيل تحت). نوع جديد = سطر بالملف، بدون ترحيل.
- شغلة = صف بجدول `job` (ترحيل 007، إضافة بس، تراجعه `server/migrations/down/007_work_board.sql`).
- **الأخذ:** `take_work` بياخد أقدم شغلة منتظرة لدور المفتاح (هيرمز/Claude) بقفل صف (`FOR UPDATE SKIP LOCKED`): اتنين بنفس اللحظة ما بيطلعوا بنفس الشغلة.
- **النبضة:** `heartbeat_work` لكل شغلة وهي شغّالة (مهما بدت قصيرة). الرد على الأخذ بيقول كل كم دقيقة (`heartbeat_every_minutes`، ربع مدة العلوق).
- **الإنهاء:** `finish_work` برابط درايف (`drive.google.com`/`docs.google.com` بس، https) وسطر نتيجة قصير. أو `fail_work` بسبب.
- **«بدّه إيد»:** فشلت، أو شغّالة بلا نبضة 20 دقيقة (إعداد `jobs.stuckMinutes`)، تتحوّل لـ«بدّه إيد». أما **المنتظرة** وما حدا أخدها 60 دقيقة (`jobs.waitingMinutes`، غالباً هيرمز واقف): تنبيه مرة وحدة، وبتضل منتظرة لهيرمز، **وبتصير كمان متاحة لClaude** (بنفس المدة، بشرط إلها بديل): أول من ياخدها منهم بيشتغلها (`viaFallback` بالرد). «بدّه إيد» بتظهر بلوحة الشغل بالإعدادات وبينبعت سطر لأحمد على تيليجرام (لو مفاتيحه محطوطة بالخزنة: `telegram.botToken` و`telegram.chatId`؛ وإلا بتضل ظاهرة باللوحة بس). **أنواع هيرمز** (`fallbackRole: claude` بـ`server/jobtypes.json`، قاعدة أحمد: أي خطوة عالقة بخط الإنتاج بيعملها Claude وبعدين بيلاقي السبب وبيصلحه): العالقة أو الفاشلة بتروح لطابور Claude وأحمد بينعلم. أما شغل Claude نفسه (فحص لقطة، لقطات فلو، تعليق صوتي، مونتاج) ما إله بديل: لو فشل أو علق بيصير «بدّه إيد» لأحمد. شغلة انحطّت قبل هالتغيير ما إلها بديل (البديل بينحفظ مع الشغلة وقت إنشائها).
- أحمد بيقدر: يرجّعها للطابور، يلغيها، أو يسكّرها «بإيده».
- Claude بيحط شغل بمفتاحه (`put_work` أو `POST /api/jobs`) ويشوف اللوحة (`list_work`).

## بنك القطع (الخطوة 1)
- أنواع القطع **بيانات** (`server/piecetypes.json`): هوك مرتبط · هوك غير مرتبط · لقطة دخيلة مرتبطة · لقطة فيديو المنتج · مشهد شرح · نهاية · CTA، وفيديو كامل مرتبط كمادة خام. لكل نوع مصادره: `real` (حقيقي) و`ai` (ذكاء اصطناعي).
- شغلة **`cut`** (قص قطع): هيرمز بياخد فيديو منزّل (`payload.source` = كود الرابط، `payload.product` = كود المنتج)، بيقصّه قطع، وبيرفع كل قطعة على الدرايف وبيسجّلها بـ`add_piece` (نوعها ورابطها ومن/إلى بالميلي ثانية). شغلة **`flow_clip`** (لقطات فلو، شغل Claude) بتسجّل قطعها بنفس الأداة.
- **مين بيعمل شو (قرار أحمد 23:13، بيانات بـ`server/jobtypes.json`):** هيرمز = `download` (تنزيل) · `cut` (قص قطع) · `classify_name` (نوع القطعة واسمها بالبنك) · `transcribe` (تفريغ) · `scenario` (سيناريو؛ لازم يكون مختلف عن اللي قبله بنفس المنتج، والفحص الآلي بالخطوة 4) · `music` (موسيقى: أصوات بشرية مش آلات). Claude = `clip_check` (فحص جودة اللقطة: الفم مع الصوت، تشوّه الوجه واليد، الكتابة ما تتغيّر؛ الراسب بيرجع للطابور) · `flow_clip` (لقطات ذكاء اصطناعي بفلو) · `voiceover` (تعليق صوتي) · `montage` (تجميع ومونتاج على قالب إعلانات أحمد الرابحة: 9-12 قطعة، كل وحدة 2-3 ثواني ع الكلمات، نص عربي بكلمة ملوّنة تطلع، شاشة نهاية). شغل هيرمز اللي علق أو فشل بيروح لClaude؛ شغل Claude ما إله بديل.
- **لسا ما اتبنى (خطوة 3/4):** فحص قالب المونتاج قبل «بيستنى مشاهدة / تم»، رجوع اللقطة الراسبة للطابور تلقائياً، فحص تفرّد السيناريو. هلق Claude بيقرّر ويفشّل الشغلة يدوياً.
- المصدر (حقيقي أو ذكاء اصطناعي) بيتحدّد من **نوع الشغلة** (`produces` بـ`server/jobtypes.json`)، مش من كلام المنفّذ. والنوع لازم يكون مسموح لهالمصدر (الفيديو الخام حقيقي بس).
- الرفض بكود: `bad_piece_type`، `bad_name`، `nothing_to_change`، `already_named`، `not_a_classify_job`، `bad_range`، `bad_source`، `bad_state` (فلاتر القراءة)، `bad_from_ms`، `bad_to_ms`، `bad_duration_ms`، `bad_drive_url`، `drive_url_required`، `bad_product`، `unknown_product`، `product_mismatch` (المنتج غير منتج الشغلة)، `bad_source_ref`، `cut_needs_range_and_source` (القطعة المقصوصة لازم مدى ومصدر)، `not_a_piece_job`، `source_not_allowed`، `too_many_pieces` (حدّ القطع للشغلة)، `not_found`، `not_yours` (القطعة لازم من شغلة شغّالة وهو آخذها)، `duplicate_piece` (نفس الملف أو نفس القص من نفس المصدر؛ سحب القطعة بيحرّر القفل). شغلة `flow_clip` (لقطات فلو) شغل Claude نفسه وبيسجّل قطعها `ai` بنفسه؛ وشغلة `cut` عالقة بياخدها Claude بالبديل وبيسجّل قطعها.
- **التصنيف والتسمية (ترحيل 010: عمود `piece.name` اختياري):** شغلة `classify_name` (`payload.product` = كود المنتج): `pieces_to_classify` بيرجّع القطع الجاهزة بلا اسم لمنتجها (ما بيشوف البنك كله)، و`classify_piece` بيحط اسم قصير (120 حرف، بلا أرقام تلفون) وبيصحّح النوع لو غلط (لازم يسمح بمصدر القطعة). `add_piece` كمان بيقبل `name`. التراجع `server/migrations/down/010_piece_name.sql`؛ تراجع 009 بيرجّع 010 معه.
- القراءة: `GET /api/pieces` و`/api/pieces/summary` (مفتاح Claude أو مفتاح بصلاحية `pieces:read` أو الجلسة)، وأداة `list_pieces`. سحب قطعة من البنك: `POST /api/pieces/:id/retire` (أحمد بس). الترحيل **009** إضافة بس، تراجعه `server/migrations/down/009_piece.sql`.
- **الناقص ومزيج البنك (خطوة 2):** `GET /api/pieces/gap[?product=CODE]` (نفس صلاحية القراءة): لكل منتج وكل نوع قطعة، المطلوب = `bank.targetVideos` × `perVideo` (من `piecetypes.json`) ÷ السقف، مقسوم حقيقي/ذكاء اصطناعي بحسب `bank.aiSharePct`، والناقص بعد الموجود، ورصيد فلو = لقطات ذكاء ناقصة × `bank.flowCreditsPerClip`. السقوف: الهوك مرة وحدة، وغيرها إعدادات `bank.cap*`. `perVideo` بيانات `piecetypes.json`.
- الحصة تحت المطلوب ← زر «اطلب لقطات» بلوحة الشغل (أحمد بس: `POST /api/pieces/queue-flow`، بيأكّد الرصيد قبل ما ينفّذ) بيحط شغلات `flow_clip` لClaude (`payload`: `product` و`piece_type` و`count`، بدفعات `bank.flowBatch`) بقد الناقص بعد اللي بالطريق، بلا تكرار. فوق المطلوب ← فلو موقوف والناقص بدّه روابط حقيقية من ميوز (طلب ميوز: لسا بدون قناة، النص بيظهر باللوحة بس).
- **المجمّع (خطوة 3، ترحيل 011 إضافة بس + تراجع `down/011_combo.sql`؛ تراجع 009 بيرفض لحد ما ينعمل تراجع 011):** كل تركيبة فيديو = وصفة قطع (`perVideo` من `piecetypes.json`: هوك + دخيلة + لقطات منتج + مشاهد شرح + نهاية + CTA) بترتيب ثابت. `POST /api/pieces/combos/plan {product}` (أحمد بس، بالجلسة) بيخطّط لحد `bank.targetVideos` تركيبة للمنتج: الأفضل أول (متوسط `piece.score` 0-100؛ الفاضية = `bank.neutralScore`) والأكثر اختلافاً (كل استخدام للقطعة بينقص `bank.diversityWeight` من درجتها)، بسقوف الاستخدام لكل نوع (الهوك مرة وحدة) وبلا ولا تركيبتين بنفس القطع؛ ما بتتحرّك رتب القديمة. الترتيب `rank` والسلسلة `batch` (حجم `bank.seriesSize`). السبب إذا طلعت أقل: `target_reached` أو `not_enough_pieces`. `POST /api/pieces/combos/queue {product, expectJobs}` (أحمد بس) بيبعت السلسلة الجاية (أول دفعة مخطّطة) كشغلات `montage` لClaude (`payload`: `product` و`rank` و`batch`)؛ `expectJobs` إلزامي (`expect_required`) وبيرفض `changed` لو أكتر من اللي شافه أحمد؛ `busy` لو في طلب شغّال. `POST /api/pieces/combos/:id/cancel` بيلغي المخطّطة (وبيلغي المنطلقة بس لو شغلة مونتاجها انلغت) وبيحرّر قطعها؛ سحب قطعة من البنك بيلغي الخطط المخطّطة اللي فيها، و`get_combo` بيرد `piece_retired` لو قطعة انسحبت بعد ما انطلقت. الطلب ذرّي (الشغلات وحالة التركيبات بمعاملة وحدة)، والخطة الواحدة حدّها 500 تركيبة (`call_limit` وبتكمّل بالضغطة الجاية). `POST /api/pieces/:id/score {score|null}` درجة قطعة (أحمد بس؛ `bad_score`). `GET /api/pieces/combos[?product=&state=]` للقراءة. أداة `get_combo {job_id}` (لآخذ شغلة المونتاج بس، `not_yours`/`not_an_assemble_job`): بترجّع قطع التركيبة بالترتيب مع روابط الدرايف، والمونتاج بيشتغل عليها. فحص القالب قبل «بيستنى مشاهدة / تم» وإعادة التركيبات الراسبة وتشابه السيناريو: خطوة 4.

## المفاتيح (من الإعدادات ← لوحة الشغل)
- «اعمل مفتاح لهيرمز»: صلاحية `jobs:hermes` بس. بينعرض **مرة وحدة**، بينلغى بزر، و«جرّب الاتصال» بيفحص الباب وآخر نداء.
- «اعمل مفتاح لClaude»: `jobs:put` و`jobs:claude` (يحط شغل ويشوف اللوحة وياخد الشغلات البديلة العالقة أو الفاشلة).
- مفتاح ميوز (الروابط) ما تغيّر ولا بيلمس اللوحة. مفتاح اللوحة ما بيقرا غيرها: كل باب ثاني 403.
- واحد فعّال لكل دور؛ لتبديله: ألغي القديم واعمل جديد.

## ما بيتسجّل
كل نداء بيغيّر شي (`job.put`، أخذ، تقدّم جديد، إنهاء، `job.fail`، علوق، `job.revive` لما شغلة علقت وعاد نبضها، `job.done_by_hand` لما أحمد بيسكّرها بإيده، `job.alert` للتنبيه، `job.waiting`، إرجاع، إلغاء) حدث باسم المفتاح بسجل الأحداث. الأخذ الفاضي (ما في شغل) والنبضة المكرّرة بنفس التقدّم ما بينسجّلوا (كل دقيقتين لكل جهاز بتكبّر السجل بلا فايدة)؛ بتتحدّث «آخر نداء» للمفتاح بالدقيقة. ما في بيانات زبائن: محتوى الشغلة مسطّح، ومفاتيح مثل تلفون/عنوان/اسم زبون مرفوضة، وأرقام تشبه التلفون بالنتيجة بتتغطّى.

**حدود:** تغطية الأرقام الشبيهة بالتلفون (أي نظام أرقام، أي فواصل) فحص إضافي مش بديل عن الاتفاق: **ما بنكتب أسماء ولا عناوين زبائن بأي حقل** (السبب والنتيجة والتقدّم نص حر، والنص بيوصل لسجل الأحداث ولسطر تيليجرام). أثر جانبي: رمز فيه 8 أرقام ورا بعض (مثل `V-20240501`) أو تاريخ `2026-05-01` بينرفض كمحتوى أو مرجع. إشعارات تيليجرام بحد 5 بالدقيقة؛ الزايد بينسجّل بالأحداث وبيبان باللوحة بس. رابط الموقع بالإشعار بيجي من `PUBLIC_URL` (اختياري).

## ربط هيرمز (مرة وحدة)
هالنص نفسه بيطلع بشاشة الإعدادات بعنوان الموقع الحقيقي. بدّل مكان المفتاح.

```
# 1) ~/.hermes/.env  (one line; the key is shown once in Mashhad: Settings > Work board)
MASHHAD_KEY=PASTE_THE_KEY_HERE

# 2) ~/.hermes/config.yaml  (add under mcp_servers; leave your other servers as they are)
mcp_servers:
  mashhad:
    url: "https://<MASHHAD-ADDRESS>/api/mcp"
    headers:
      Authorization: "Bearer ${MASHHAD_KEY}"   # or paste the key here instead of the variable
    timeout: 120
    connect_timeout: 30

# 3) In a Hermes session, load it:
/reload-mcp

# 4) One cron, every 2 minutes (if your Hermes version words the schedule differently, see: hermes cron create --help)
hermes cron create "every 2m" "You are the production worker of Mashhad. Use ONLY the mashhad MCP tools for the board. 1) Call take_work. If it answers no_work, stop and say nothing. 2) Otherwise do the job on this server by its type and payload: download = download the source video; transcribe = transcribe the audio; scenario = write the scenario (it must be clearly different from the earlier scenarios of the same product; if it is too close, write another one before you finish); music = prepare the music (vocal sounds, no instruments) and upload it; classify_name = call pieces_to_classify with the job id, watch each piece on Drive, then call classify_piece for each one with its short name (and the right piece type if it is wrong); never put customer names or phones in a name; cut = cut the downloaded video into typed pieces (hook_related, hook_unrelated, intrusive_related, product_clip, explain_scene, ending, cta, or the whole video as raw_related): upload each piece to Google Drive, then call add_piece once per piece with the job id, the piece type, the Drive link and from_ms/to_ms (every cut piece needs its range, and the job must carry the source link; if add_piece answers with a short code, fix the input or fail_work, never retry the same call); Flow clips, clip checks, voiceover and montage are done by Claude, not by you: never take them. 3) While a job runs, call heartbeat_work with the job id at least every heartbeat_every_minutes minutes (for every job, however short it looks). 4) Upload every output file to Google Drive, then DELETE the local copies (downloads, temp files, renders). Nothing stays on this server. 5) Call finish_work with the job id, the Drive link and one short result line. 6) If you cannot finish, call fail_work with one short reason. Never write customer names, phones or addresses anywhere. After a job is finished, take the next one until take_work says no_work." --name mashhad-work

```

## البوابة
`POST /api/mcp`: MCP (Streamable HTTP، ردود JSON بس، بدون SSE؛ GET بيرجع 405). الأدوات: `take_work` · `heartbeat_work` · `finish_work` · `fail_work` · `add_piece` · `pieces_to_classify` · `classify_piece` · `get_combo` (دور منفّذ)، و`put_work` · `list_work` (`jobs:put`)، و`list_pieces` (`jobs:put` أو `pieces:read`). المفتاح بيشوف أدواته بس بـ`tools/list`؛ غيرها «أداة مجهولة». نفس العمليات REST: `/api/jobs` (`GET`/`POST`)، `/api/jobs/take`، `/api/jobs/:id/(heartbeat|finish|fail)`، والأحمد بس `/api/jobs/:id/(requeue|cancel|done)` و`/api/jobs/keys`.

## التراجع
`psql -f server/migrations/down/007_work_board.sql` (بيمسح جدول الشغل وسجل ترحيله؛ سجل الأحداث بيضل). بعدها الخادم القديم بيشتغل عادي.
