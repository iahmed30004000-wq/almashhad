-- بنك القطع: كل قطعة (هوك، لقطة دخيلة، فيديو منتج، شرح، نهاية، CTA، أو فيديو كامل خام) صف واحد، حقيقية (real) أو ذكاء اصطناعي (ai).
-- إضافة بس: جدول جديد، ولا شي موجود بيتغيّر. التراجع: server/migrations/down/009_piece.sql
-- أنواع القطع ومصادرها بيانات (server/piecetypes.json) مش قيد بالقاعدة، فنوع أو مصدر جديد ما بيحتاج ترحيل.
-- الخطوة 4 (عدم التكرار) بتضيف جدول piece_use (القطعة، الفيديو، الوقت)؛ عمود uses هون عدّاد مبسّط بيتحدّث بنفس العملية.
CREATE TABLE piece (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id  uuid REFERENCES product(id),                          -- NULL = عنقود «عام»
  type        text NOT NULL CHECK (type ~ '^[a-z][a-z_]{1,39}$'),
  source      text NOT NULL CHECK (source ~ '^[a-z][a-z_]{1,19}$'),            -- real | ai (المصادر المسموحة بيانات: piecetypes.json)
  state       text NOT NULL DEFAULT 'ready' CHECK (state IN ('ready', 'retired')),
  source_ref  text CHECK (source_ref IS NULL OR source_ref ~ '^[A-Za-z0-9._-]{1,100}$'),  -- الرابط/الفيديو اللي انقصّت منه (قطعة حقيقية)
  from_ms     integer CHECK (from_ms IS NULL OR from_ms >= 0),
  to_ms       integer,
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms > 0),   -- مدة القطعة (حقيقية: to-from؛ ذكاء اصطناعي: من الشغلة)
  drive_url   text NOT NULL CHECK (drive_url ~ '^https://[^\s]+$' AND length(drive_url) <= 500),
  job_id      uuid REFERENCES job(id) ON DELETE SET NULL,           -- شغلة القص أو اللقطات اللي طلّعتها
  made_by     text NOT NULL,
  uses        integer NOT NULL DEFAULT 0 CHECK (uses >= 0),         -- كم فيديو استعملها (بتحدّثه خطوة التجميع)
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((from_ms IS NULL) = (to_ms IS NULL)),
  CHECK (to_ms IS NULL OR to_ms > from_ms)
);
-- ما بتنسجّل القطعة نفسها مرتين: نفس ملف الدرايف، ونفس القص من نفس المصدر (القطعة المسحوبة بتحرّر مكانها)
CREATE UNIQUE INDEX piece_drive_key ON piece (drive_url) WHERE state = 'ready';
CREATE UNIQUE INDEX piece_cut_key ON piece (source_ref, type, from_ms, to_ms) WHERE state = 'ready' AND source_ref IS NOT NULL AND from_ms IS NOT NULL;
-- العدّ لكل منتج ونوع ومصدر (القطع الجاهزة بس)
CREATE INDEX piece_count_idx ON piece (product_id, type, source) WHERE state = 'ready';
CREATE INDEX piece_job_idx ON piece (job_id) WHERE job_id IS NOT NULL;
