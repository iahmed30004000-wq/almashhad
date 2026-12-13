-- تراجع 009 (يدوي): بيمسح جدول القطع وسجل ترحيله (الملفات على الدرايف ما بتنمسح). الخادم القديم بيشتغل عادي.
BEGIN;
DO $$ BEGIN IF to_regclass('public.combo') IS NOT NULL THEN RAISE EXCEPTION 'شغّل تراجع 011 (combo) أول'; END IF; END $$;
DROP TABLE IF EXISTS piece;
DELETE FROM schema_migrations WHERE name IN ('009_piece.sql', '010_piece_name.sql'); -- 010 بتعتمد على الجدول: رجوعها مع 009
COMMIT;
