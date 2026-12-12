-- تراجع 009 (يدوي): بيمسح جدول القطع وسجل ترحيله (الملفات على الدرايف ما بتنمسح). الخادم القديم بيشتغل عادي.
BEGIN;
DROP TABLE IF EXISTS piece;
DELETE FROM schema_migrations WHERE name = '009_piece.sql';
COMMIT;
