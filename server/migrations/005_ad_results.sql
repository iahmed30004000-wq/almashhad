-- المرحلة 7: نتائج الإعلانات اليومية المسحوبة من الميديا باير (قراءة بس) وربطها بالفيديوهات.
-- الإعلان اللي ما انربط ما بنخمّنه: بيبقى video_id فاضي وبينعرض بقائمة «إعلانات بلا فيديو».

CREATE TABLE ad_day (
  ad_name    text NOT NULL CHECK (length(ad_name) BETWEEN 1 AND 300),
  day        date NOT NULL,
  spend      numeric(14, 2) NOT NULL CHECK (spend >= 0),
  orders     integer NOT NULL CHECK (orders >= 0),
  delivered  integer NOT NULL CHECK (delivered >= 0),
  collected  integer NOT NULL CHECK (collected >= 0),
  engagement numeric(7, 4) CHECK (engagement IS NULL OR engagement BETWEEN 0 AND 1),
  video_id   uuid REFERENCES video (id),
  row_hash   text NOT NULL,
  pulled_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ad_name, day),
  CHECK (delivered <= orders AND collected <= delivered)
) WITH (fillfactor = 90);
CREATE INDEX ad_day_video_idx ON ad_day (video_id, day) WHERE video_id IS NOT NULL;
CREATE INDEX video_ad_name_idx ON video_ad (ad_name) WHERE ad_name IS NOT NULL;
CREATE INDEX ad_day_unlinked_idx ON ad_day (ad_name) WHERE video_id IS NULL;

-- سحبة: نفس قاعدة الاستيراد: كل صف داخل = انخزن + تعدّل + ما تغيّر + انرفض (القاعدة بتفرضها)
CREATE TABLE sync_run (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  started_by  text NOT NULL,
  state       text NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done', 'failed')),
  from_day    date NOT NULL,
  to_day      date NOT NULL,
  rows_in     integer NOT NULL DEFAULT 0,
  stored      integer NOT NULL DEFAULT 0,
  updated     integer NOT NULL DEFAULT 0,
  unchanged   integer NOT NULL DEFAULT 0,
  refused     integer NOT NULL DEFAULT 0,
  linked      integer NOT NULL DEFAULT 0,   -- صفوف انربطت بفيديو بهالسحبة (بما فيها قديمة كانت بلا ربط)
  error       text,
  CHECK (to_day >= from_day),
  CHECK (state <> 'done' OR rows_in = stored + updated + unchanged + refused)
);
CREATE INDEX sync_run_started_idx ON sync_run (started_at DESC);
CREATE UNIQUE INDEX sync_run_one_running ON sync_run ((true)) WHERE state = 'running';

CREATE TABLE sync_refusal (
  run_id uuid NOT NULL REFERENCES sync_run (id) ON DELETE CASCADE,
  row_no integer NOT NULL,
  reason text NOT NULL,
  PRIMARY KEY (run_id, row_no)
);
