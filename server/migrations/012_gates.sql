-- بوابات الجودة (خطوة 4): نتيجة الفحص لكل شغلة (سيناريو/مونتاج/لقطة)، ونصوص السيناريوهات المقبولة لفحص التشابه، وحالتين جداد للتركيبة.
-- إضافة بس. التراجع: server/migrations/down/012_gates.sql
CREATE TABLE job_check (
  job_id uuid PRIMARY KEY REFERENCES job(id) ON DELETE CASCADE,
  kind   text NOT NULL CHECK (kind IN ('scenario', 'montage', 'clip')),
  ok     boolean NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE scenario_text (
  job_id     uuid PRIMARY KEY REFERENCES job(id) ON DELETE CASCADE,
  product_id uuid REFERENCES product(id),
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 6000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scenario_text_product_idx ON scenario_text (product_id, created_at DESC);
-- review = بيستنى مشاهدة (المونتاج مرّ بفحص القالب)، done = تم (أحمد شافه)
ALTER TABLE combo DROP CONSTRAINT combo_state_check;
ALTER TABLE combo ADD CONSTRAINT combo_state_check CHECK (state IN ('planned', 'queued', 'review', 'done', 'canceled'));
