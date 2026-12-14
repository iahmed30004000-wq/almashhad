-- تراجع 016 (يدوي): بتروح المرآة كلها (بتنسحب من جديد من الميديا باير)؛ ما في شي قديم بيتأثر.
BEGIN;
DROP TABLE IF EXISTS hub_pull;
DROP TABLE IF EXISTS hub_result;
DROP TABLE IF EXISTS hub_video;
DROP TABLE IF EXISTS hub_country;
DELETE FROM schema_migrations WHERE name = '016_hub_mirror.sql';
COMMIT;
