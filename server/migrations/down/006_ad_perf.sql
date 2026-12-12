-- تراجع 006 (يدوي): بيمسح جداول سحب الباب الجديد وسجل ترحيلها. ad_day القديم وسجل السحبات (sync_run) بيضلوا.
BEGIN;
DROP TABLE IF EXISTS ad_judge;
DROP TABLE IF EXISTS ad_product;
DROP TABLE IF EXISTS ad_perf;
DELETE FROM schema_migrations WHERE name IN ('006_ad_perf.sql', '008_ad_product_signed.sql');
COMMIT;
