-- الماكينة بتغذّي حالها: حالة إنذار «اللوحة الفاضية» لكل منتج (من أي وقت هو ناقص وما إله شغلة، وهل انبعت إنذاره). إضافة بس: جدول جديد، وفهرسان على جدول `job` (بدون CONCURRENTLY: جدول صغير، وبيقفل الكتابة لحظات).
-- الجدول جديد؛ والفهرسان على جدول `job` بدون CONCURRENTLY (جدول صغير، وبيقفل الكتابة لحظات).
-- التراجع: server/migrations/down/017_feed_state.sql
CREATE TABLE feed_state (
  product     text PRIMARY KEY CHECK (product ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
  empty_since timestamptz NOT NULL DEFAULT now(),
  alarmed_at  timestamptz
);
-- فهارس للماكينة (منع التكرار والعدّ): الشغلات حسب منتجها، والتصنيف حسب القص اللي طلعه
CREATE INDEX job_payload_product_idx ON job ((payload->>'product'));
CREATE INDEX job_payload_from_idx ON job ((payload->>'from_job')) WHERE payload ? 'from_job';
