-- تراجع 011 (يدوي): بيمسح جدولي التركيبات وعمود الدرجة وسجل ترحيله. الخادم القديم بيشتغل عادي.
BEGIN;
DO $$ BEGIN IF to_regclass('public.job_check') IS NOT NULL THEN RAISE EXCEPTION 'شغّل تراجع 012 (gates) أول'; END IF; END $$;
DROP TABLE IF EXISTS combo_piece;
DROP TABLE IF EXISTS combo;
ALTER TABLE IF EXISTS piece DROP COLUMN IF EXISTS score;
DELETE FROM schema_migrations WHERE name = '011_combo.sql';
COMMIT;
