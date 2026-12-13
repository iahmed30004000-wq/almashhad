-- تراجع 012: الحالتين الجداد بترجع «منطلقة»، وبتنحذف جداول البوابات.
BEGIN;
-- خسارة معلومة: «بيستنى مشاهدة» و«تم» بيرجعوا «منطلقة» (الخادم القديم ما بيعرفهم)
UPDATE combo SET state = 'queued' WHERE state IN ('review', 'done');
ALTER TABLE combo DROP CONSTRAINT IF EXISTS combo_state_check;
ALTER TABLE combo ADD CONSTRAINT combo_state_check CHECK (state IN ('planned', 'queued', 'canceled'));
DROP TABLE IF EXISTS scenario_text;
DROP TABLE IF EXISTS job_check;
DELETE FROM schema_migrations WHERE name = '012_gates.sql';
COMMIT;
