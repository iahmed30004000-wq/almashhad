-- سحب نتائج الإعلانات من باب «أداء الإبداعات» الجديد (ميديا باير D240): صف لكل إعلان لكل يوم، لكل إعلان مش بس اللي بسكربت استوديو.
-- إضافة بس: ad_day القديم (من الباب القديم) ما انلمس ولا انمسح؛ السحب الجديد بيكتب هون. الأرقام جاهزة من الميديا باير؛ الناقص null مش صفر.

CREATE TABLE ad_perf (
  ad_id         text NOT NULL CHECK (ad_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
  day           date NOT NULL,
  adset_id      text CHECK (adset_id IS NULL OR adset_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
  campaign_id   text CHECK (campaign_id IS NULL OR campaign_id ~ '^[A-Za-z0-9_.-]{1,64}$'),
  ad_name       text CHECK (ad_name IS NULL OR length(ad_name) BETWEEN 1 AND 300),
  creative_code text CHECK (creative_code IS NULL OR creative_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  country       text CHECK (country IS NULL OR country ~ '^[A-Za-z0-9_.-]{1,40}$'),
  product_code  text CHECK (product_code IS NULL OR product_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  spend         numeric(14, 2) CHECK (spend IS NULL OR spend >= 0),        -- صرف الصفحة (فيه رسوم البطاقة)
  meta_spend    numeric(14, 2) CHECK (meta_spend IS NULL OR meta_spend >= 0),
  impressions   integer CHECK (impressions IS NULL OR impressions >= 0),
  video3s       integer CHECK (video3s IS NULL OR video3s >= 0),
  results       integer CHECK (results IS NULL OR results >= 0),          -- Purchase بالبكسل
  pixel_cost    numeric(14, 4) CHECK (pixel_cost IS NULL OR pixel_cost >= 0),
  real_cost     numeric(14, 4) CHECK (real_cost IS NULL OR real_cost >= 0),
  orders        integer NOT NULL CHECK (orders >= 0),
  mature_orders integer NOT NULL CHECK (mature_orders >= 0),
  confirmed     integer NOT NULL CHECK (confirmed >= 0),
  delivered     integer NOT NULL CHECK (delivered >= 0),
  collected     integer NOT NULL CHECK (collected >= 0),
  rate_missing  text CHECK (rate_missing IS NULL OR rate_missing ~ '^[A-Za-z0-9_.,-]{1,40}$'),
  video_id      uuid REFERENCES video (id),
  row_hash      text NOT NULL,
  pulled_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ad_id, day),
  CHECK (confirmed <= mature_orders AND mature_orders <= orders AND delivered <= orders AND collected <= delivered)
) WITH (fillfactor = 90);
CREATE INDEX ad_perf_video_idx ON ad_perf (video_id, day) WHERE video_id IS NOT NULL;
CREATE INDEX ad_perf_unlinked_idx ON ad_perf (ad_id) WHERE video_id IS NULL;

-- اقتصاديات المنتج (نقطة التعادل وغيرها) كما بترجع من الباب: للحكم بمرحلة لاحقة. الناقص null.
CREATE TABLE ad_product (
  product_code          text PRIMARY KEY CHECK (product_code ~ '^[A-Za-z0-9_.-]{1,40}$'),
  home_market           text CHECK (home_market IS NULL OR home_market ~ '^[A-Za-z0-9_.-]{1,40}$'),
  break_even_usd        numeric(12, 2) CHECK (break_even_usd IS NULL OR break_even_usd >= 0),
  economics_margin_usd  numeric(12, 2),
  target_order_cost_usd numeric(12, 2) CHECK (target_order_cost_usd IS NULL OR target_order_cost_usd >= 0),
  economics_estimated   boolean,
  pulled_at             timestamptz NOT NULL DEFAULT now()
);

-- إعدادات حكم المالك كما بترجع من الباب (صف واحد، آخر سحبة ناجحة).
CREATE TABLE ad_judge (
  only_row  boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  data      jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object' AND length(data::text) <= 4000),
  pulled_at timestamptz NOT NULL DEFAULT now()
);
