-- تراجع الترحيل 006 (يدوي، مش بيتشغّل تلقائي): بيمسح لوحة الشغل وسجل ترحيلها. السجل (events) بيضل.
BEGIN;
DROP TABLE IF EXISTS job;
DELETE FROM schema_migrations WHERE name = '006_work_board.sql';
COMMIT;
