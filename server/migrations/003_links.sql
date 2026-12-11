-- المرحلة 5 (القفل الأول: الرابط): المنتجات، الحسابات الخارجية، الروابط. جداول جديدة بس؛ ما بنلمس جدول موجود.
CREATE TABLE product (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),   -- كود المنتج من نظام الطلبات
  name       text NOT NULL CHECK (btrim(name) <> ''),
  kind       text NOT NULL CHECK (kind IN ('exact', 'fit')),                      -- exact: لازم المنتج نفسه · fit: بيركّب عليه
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX product_code_key ON product (lower(code));

CREATE TABLE source_account (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform       text NOT NULL CHECK (platform IN ('youtube', 'tiktok', 'instagram', 'facebook', 'x', 'snapchat', 'web')),
  handle         text NOT NULL CHECK (handle = lower(handle) AND handle ~ '^[a-z0-9][a-z0-9._-]{0,99}$'),
  is_own         boolean NOT NULL DEFAULT false,   -- صفحة أحمد: ممنوع نجيب منها روابط
  blocked_reason text CHECK (blocked_reason IS NULL OR btrim(blocked_reason) <> ''),  -- مصدر ممنوع: السبب
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX source_account_key ON source_account (platform, handle);

CREATE TABLE link (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq               bigserial NOT NULL,                       -- رقم يتقال بصوت عالي: «رابط 214»
  platform          text NOT NULL CHECK (platform IN ('youtube', 'tiktok', 'instagram', 'facebook', 'x', 'snapchat', 'web')),
  platform_video_id text,                                     -- null للعناوين اللي ما إلها معرّف (web)
  canonical_url     text NOT NULL,
  raw_url           text NOT NULL,
  account_id        uuid REFERENCES source_account (id),
  state             text NOT NULL DEFAULT 'new' CHECK (state IN ('new')),
  found_by          text NOT NULL,
  found_for_product uuid REFERENCES product (id),
  created_at        timestamptz NOT NULL DEFAULT now()
);
-- القفل: الفيديو الواحد صف واحد. القاعدة هي اللي بتمنع التكرار، مش العادة.
CREATE UNIQUE INDEX link_video_key ON link (platform, platform_video_id);
CREATE UNIQUE INDEX link_canonical_key ON link (canonical_url) WHERE platform_video_id IS NULL;
CREATE UNIQUE INDEX link_seq_key ON link (seq);
