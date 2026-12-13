-- تراجع 015 (يدوي): الذهبية والمسكّرة بيرجعوا «تم» (الخادم القديم ما بيعرفهم)؛ بتضيع معلومة الحكم.
BEGIN;
UPDATE combo SET state = 'done' WHERE state IN ('golden', 'closed');
ALTER TABLE combo DROP CONSTRAINT IF EXISTS combo_state_check;
ALTER TABLE combo ADD CONSTRAINT combo_state_check CHECK (state IN ('planned', 'queued', 'review', 'done', 'canceled'));
ALTER TABLE combo DROP COLUMN IF EXISTS verdict_by, DROP COLUMN IF EXISTS verdict_at;
DELETE FROM schema_migrations WHERE name = '015_verdict.sql';
COMMIT;
