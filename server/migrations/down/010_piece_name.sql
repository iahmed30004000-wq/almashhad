-- تراجع 010 (يدوي): بيشيل عمود الاسم وسجل ترحيله. الخادم القديم بيشتغل عادي (ما بيقراه).
BEGIN;
ALTER TABLE IF EXISTS piece DROP COLUMN IF EXISTS name;
DELETE FROM schema_migrations WHERE name = '010_piece_name.sql';
COMMIT;
