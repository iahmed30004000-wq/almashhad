-- تراجع 014 (يدوي): بيشيل الفهرس وسجل ترحيله. ما في بيانات بتضيع.
BEGIN;
DROP INDEX IF EXISTS job_download_src_idx;
DELETE FROM schema_migrations WHERE name = '014_download_index.sql';
COMMIT;
