-- مرآة قراءة الميديا باير (hub-read.v1): بنك الفيديو ونتائج التيست لكل بلد، وسجل السحبات، وقائمة البلدان. إضافة بس (ما في عمود ولا جدول قديم بينلمس).
-- الحكم (verdict) بيتخزّن زي ما إجا للعرض؛ المشهد ما بيحسبه. التراجع: server/migrations/down/016_hub_mirror.sql
CREATE TABLE hub_country (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  position integer NOT NULL
);
INSERT INTO hub_country (code, name, position) VALUES ('SY', 'سوريا', 1), ('JO', 'الأردن', 2);

CREATE TABLE hub_video (
  number text PRIMARY KEY,
  job text NOT NULL,
  product_code text NOT NULL,
  status text NOT NULL,
  created_at timestamptz,
  updated_at timestamptz,
  pulled_at timestamptz NOT NULL
);
CREATE INDEX hub_video_product ON hub_video (product_code);

-- نتيجة تيست لكل (فيديو، بلد): ما في صف = «ما انحكم بهالبلد» (ما بنخمّن ولا بننسخ من بلد تاني)
CREATE TABLE hub_result (
  number text NOT NULL,
  country text NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
  product_code text NOT NULL,
  verdict text,
  decided_on date,
  basis text,
  confirmed_orders integer,
  pulled_at timestamptz NOT NULL,
  PRIMARY KEY (number, country)
);
CREATE INDEX hub_result_product ON hub_result (product_code);

-- كل سحبة لباب: كمان فشلها (error = كود، مش نص خام)
CREATE TABLE hub_pull (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('videos', 'results')),
  country text,
  at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  fetched integer NOT NULL DEFAULT 0,
  skipped integer NOT NULL DEFAULT 0,
  error text,
  cursor text -- لو السحبة وقفت عالسقف («ناقصة»): السحبة الجاية بتكمّل من هون
);
CREATE INDEX hub_pull_last ON hub_pull (kind, country, id DESC);
