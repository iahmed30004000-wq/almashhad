-- تراجع الترحيل 007 (يدوي، مش بيتشغّل تلقائي؛ لو الترحيل 009 مطبّق شغّل تراجعه أول لأن جدول القطع بيعتمد على job): بيمسح لوحة الشغل وسجل ترحيلها. السجل (events) بيضل.
BEGIN;
DO $$ BEGIN IF to_regclass('public.piece') IS NOT NULL THEN RAISE EXCEPTION 'شغّل تراجع 009 (piece) أول'; END IF; END $$;
DROP TABLE IF EXISTS job;
DELETE FROM schema_migrations WHERE name = '007_work_board.sql';
COMMIT;
