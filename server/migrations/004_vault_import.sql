-- المرحلة 6: خزنة المفاتيح (مشفّرة)، مصادر الاستيراد وتشغيلاته، الفيديوهات وربطها بالإعلانات. إضافة بس، ما بتمسح شي.

-- المفاتيح: القيمة مشفّرة (AES-256-GCM)، ما بترجع للمتصفح أبداً. اسم المفتاح من قائمة مسموحة بالكود.
CREATE TABLE vault (
  name       text PRIMARY KEY,
  ciphertext text NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- مصدر استيراد: ملف على درايف (أو ورقة من شيت). الربط بين الأعمدة والحقول بيانات (mapping)، مش كود.
CREATE TABLE import_source (
  id         text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  entity     text NOT NULL CHECK (entity IN ('links', 'videos', 'ads', 'products')),
  file_id    text NOT NULL CHECK (file_id ~ '^[A-Za-z0-9_-]{10,128}$'),
  tab        text CHECK (tab IS NULL OR btrim(tab) <> ''),
  mapping    jsonb NOT NULL DEFAULT '{}'::jsonb,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- تشغيلة استيراد: الحساب لازم يسكّر للصف الأخير (rows_in = stored + updated + unchanged + refused).
CREATE TABLE import_run (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id    text NOT NULL REFERENCES import_source (id),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  started_by   text NOT NULL,
  state        text NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done', 'failed')),
  rows_in      integer NOT NULL DEFAULT 0,
  stored       integer NOT NULL DEFAULT 0,
  updated      integer NOT NULL DEFAULT 0,
  unchanged    integer NOT NULL DEFAULT 0,
  refused      integer NOT NULL DEFAULT 0,
  blank        integer NOT NULL DEFAULT 0,   -- أسطر فاضية: ما بتنعدّ بالحساب، بس بنسجّلها
  error        text,
  CHECK (state <> 'done' OR rows_in = stored + updated + unchanged + refused)
);
CREATE INDEX import_run_source_idx ON import_run (source_id, started_at DESC);
-- تشغيلة وحدة شغّالة لكل مصدر بنفس الوقت (القاعدة بتمنع، مش الكود)
CREATE UNIQUE INDEX import_run_one_running ON import_run (source_id) WHERE state = 'running';

CREATE TABLE import_refusal (
  run_id   uuid NOT NULL REFERENCES import_run (id),
  row_no   integer NOT NULL,
  reason   text NOT NULL,
  detail   text NOT NULL DEFAULT '',
  raw      jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (run_id, row_no)
);

-- الفيديو (سجل بنك الفيديوهات): الكود الواضح، المنتج، وسلسلة النسب (رابط مرجعي ← هوك ← سيناريو).
CREATE TABLE video (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code              text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$'),
  product_id        uuid REFERENCES product (id),
  title             text,
  state             text,
  hook_text         text,
  scenario          text,
  reference_link_id uuid REFERENCES link (id),
  parent_code       text,
  extra             jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_hash          text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX video_code_key ON video (lower(code));
CREATE INDEX video_product_idx ON video (product_id);
CREATE INDEX video_link_idx ON video (reference_link_id);

-- إعلان مربوط بفيديو (من ads-mapping): معرّف الإعلان بيجي من الميديا باير، والأرقام بتنسحب بمرحلة لاحقة.
CREATE TABLE video_ad (
  ad_id      text PRIMARY KEY CHECK (ad_id ~ '^[A-Za-z0-9_-]{3,64}$'),
  video_id   uuid NOT NULL REFERENCES video (id),
  ad_name    text,
  country    text,
  row_hash   text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_ad_video_idx ON video_ad (video_id);
