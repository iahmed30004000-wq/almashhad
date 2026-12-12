-- المجمّع (خطوة 3): كل «تركيبة» فيديو = صف بجدول combo وقطعها بجدول combo_piece (بالترتيب). إضافة بس.
-- piece.score: درجة القطعة 0-100 (فاضية = محايدة)؛ بتتعبّى لاحقاً من حكم الأداء. التراجع: server/migrations/down/011_combo.sql
-- ما في تركيبتين فعّالتين بنفس القطع (مفتاح recipe_key)؛ الملغية بتحرّر مكانها وبتحرّر استخدام قطعها.
ALTER TABLE piece ADD COLUMN score smallint CHECK (score IS NULL OR score BETWEEN 0 AND 100);
CREATE TABLE combo (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES product(id),
  recipe_key text NOT NULL CHECK (recipe_key ~ '^[0-9a-f]{64}$'),   -- sha256 لمعرّفات القطع (مرتّبة): نفس القطع = نفس التركيبة
  rank       integer NOT NULL CHECK (rank >= 1),                    -- الترتيب بالمنتج: الأفضل والأكثر اختلافاً أول
  batch      integer NOT NULL CHECK (batch >= 1),                   -- رقم السلسلة (دفعة بحجم bank.seriesSize)
  score      integer NOT NULL CHECK (score BETWEEN 0 AND 100),      -- متوسط درجات قطعها وقت الترتيب
  state      text NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'queued', 'canceled')),
  job_id     uuid REFERENCES job(id) ON DELETE SET NULL,            -- شغلة المونتاج
  made_by    text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX combo_key ON combo (recipe_key) WHERE state <> 'canceled';
CREATE UNIQUE INDEX combo_rank_key ON combo (product_id, rank);
CREATE UNIQUE INDEX combo_job_key ON combo (job_id) WHERE job_id IS NOT NULL;                   -- كل شغلة مونتاج إلها تركيبة وحدة
CREATE INDEX combo_product_idx ON combo (product_id, state, rank);
CREATE TABLE combo_piece (
  combo_id uuid NOT NULL REFERENCES combo(id) ON DELETE CASCADE,
  pos      integer NOT NULL CHECK (pos >= 1),
  piece_id uuid NOT NULL REFERENCES piece(id),
  PRIMARY KEY (combo_id, pos)
);
CREATE INDEX combo_piece_piece_idx ON combo_piece (piece_id);
