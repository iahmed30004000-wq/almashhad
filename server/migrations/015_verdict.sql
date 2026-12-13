-- الحكم اليدوي (ح11): بعد ما أحمد يشوف الفيديو («تم») بيحكم عليه: «مشي» ← ذهبية، «ما مشي» ← مسكّرة (ما بتنجرّب مرة تانية: مفتاحها بيضل محجوز).
-- حالتين جداد وعمودين بس. التراجع: server/migrations/down/015_verdict.sql
ALTER TABLE combo DROP CONSTRAINT combo_state_check;
ALTER TABLE combo ADD CONSTRAINT combo_state_check CHECK (state IN ('planned', 'queued', 'review', 'done', 'golden', 'closed', 'canceled'));
ALTER TABLE combo ADD COLUMN verdict_at timestamptz;
ALTER TABLE combo ADD COLUMN verdict_by text;
