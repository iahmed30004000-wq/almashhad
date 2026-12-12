-- تراجع الترحيل 007 (يدوي، مش بيتشغّل تلقائي؛ لو الترحيل 009 مطبّق شغّل تراجعه أول لأن جدول القطع بيعتمد على job): بيمسح لوحة الشغل وسجل ترحيلها. السجل (events) بيضل.
BEGIN;
DROP TABLE IF EXISTS job;
DELETE FROM schema_migrations WHERE name = '007_work_board.sql';
COMMIT;
