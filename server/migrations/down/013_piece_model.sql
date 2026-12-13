-- تراجع 013 (يدوي): بيشيل أعمدة نموذج القطعة وسجل ترحيله. الخادم القديم بيشتغل عادي (ما بيقراها). الأرقام والأوصاف المكتوبة بتضيع.
BEGIN;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM piece WHERE source = 'own') THEN RAISE EXCEPTION 'فيه قطع «تصويرنا» (own): الخادم القديم ما بيعرفها، اسحبها أو انقلها أول'; END IF; END $$;
DROP INDEX IF EXISTS piece_fp_idx;
DROP INDEX IF EXISTS piece_file_idx;
DROP INDEX IF EXISTS piece_seq_key;
ALTER TABLE IF EXISTS piece DROP COLUMN IF EXISTS fingerprint, DROP COLUMN IF EXISTS drive_file_id, DROP COLUMN IF EXISTS clean, DROP COLUMN IF EXISTS shot_desc, DROP COLUMN IF EXISTS spoken_text, DROP COLUMN IF EXISTS description, DROP COLUMN IF EXISTS seq;
DELETE FROM schema_migrations WHERE name = '013_piece_model.sql';
COMMIT;
