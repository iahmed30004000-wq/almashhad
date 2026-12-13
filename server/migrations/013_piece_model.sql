-- نموذج القطعة (ح2): رقم لكل قطعة (P1، P2…)، وصفها، نص كلامها، وصف اللقطة، «نظيفة؟»، معرّف ملف الدرايف، وبصمة الصورة.
-- إضافة أعمدة بس، ولا شي موجود بيتغيّر. التراجع: server/migrations/down/013_piece_model.sql
-- seq: رقم يتسحب من تسلسل بالقاعدة، فكاتبين بنفس اللحظة بياخدوا رقمين مختلفين، والرقم المسحوب ما بينعطى مرة تانية (حتى لو القطعة انسحبت).
ALTER TABLE piece ADD COLUMN seq bigserial;
-- القطع الموجودة: الرقم بترتيب الإنشاء (مش بترتيب الصفوف الفيزيائي)، والتسلسل بيكمّل من آخر رقم
UPDATE piece SET seq = x.n FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM piece) x WHERE piece.id = x.id;
SELECT setval(pg_get_serial_sequence('piece', 'seq'), COALESCE((SELECT max(seq) FROM piece), 1), (SELECT count(*) > 0 FROM piece));
CREATE UNIQUE INDEX piece_seq_key ON piece (seq);
ALTER TABLE piece ADD COLUMN description text CHECK (description IS NULL OR length(description) BETWEEN 1 AND 600);   -- شو هي القطعة
ALTER TABLE piece ADD COLUMN spoken_text text CHECK (spoken_text IS NULL OR length(spoken_text) BETWEEN 1 AND 2000);  -- الكلام المسموع فيها
ALTER TABLE piece ADD COLUMN shot_desc text CHECK (shot_desc IS NULL OR length(shot_desc) BETWEEN 1 AND 600);         -- وصف اللقطة نفسها (الصورة)
-- NULL = لسا ما انحكم عليها؛ false = عليها كتابة أو علامة غريبة (ما بتدخل بالتجميع ولا بالعدّ)
ALTER TABLE piece ADD COLUMN clean boolean;
-- معرّف الملف بالدرايف: ما بيتغيّر لو تغيّر اسم الملف أو مكانه. فهرس عادي مش فريد: الفحص بالتطبيق (القطع القديمة ما إلها معرّف).
ALTER TABLE piece ADD COLUMN drive_file_id text CHECK (drive_file_id IS NULL OR drive_file_id ~ '^[A-Za-z0-9_-]{10,128}$');
CREATE INDEX piece_file_idx ON piece (drive_file_id) WHERE drive_file_id IS NOT NULL AND state = 'ready';
-- بصمة صورة (hash) بيحسبها المنفّذ: نفس الصور باسم تاني بتنمسك
ALTER TABLE piece ADD COLUMN fingerprint text CHECK (fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{8,128}$');
CREATE INDEX piece_fp_idx ON piece (fingerprint) WHERE fingerprint IS NOT NULL AND state = 'ready';
