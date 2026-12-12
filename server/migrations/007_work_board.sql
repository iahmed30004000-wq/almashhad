-- لوحة الشغل: كل شغلة (تنزيل · تفريغ · سيناريو · صوت · لقطات · مونتاج) صف واحد؛ المنفّذ (هيرمز/Claude) بياخدها ويسجّل نتيجتها.
-- إضافة بس: جدول جديد، ولا شي موجود بيتغيّر. التراجع: server/migrations/down/007_work_board.sql
-- أنواع الشغل بيانات (server/jobtypes.json) مش قيد بالقاعدة، فنوع جديد ما بيحتاج ترحيل.

CREATE TABLE job (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type          text NOT NULL CHECK (type ~ '^[a-z][a-z_]{1,29}$'),
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'needs_hand', 'canceled')),
  role          text NOT NULL CHECK (role ~ '^[a-z][a-z_]{1,19}$'),          -- مين بيشتغلها هلق
  fallback_role text CHECK (fallback_role IS NULL OR fallback_role ~ '^[a-z][a-z_]{1,19}$'), -- مين بياخدها لو فشلت (مثلاً لقطات ← Claude)
  ref           text CHECK (ref IS NULL OR length(ref) BETWEEN 1 AND 100),    -- كود المنتج أو الفيديو (مرجع قصير، مش بيانات زبون)
  payload       jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object' AND length(payload::text) <= 2000),
  put_by        text NOT NULL,
  put_at        timestamptz NOT NULL DEFAULT now(),
  queued_at     timestamptz NOT NULL DEFAULT now(),                          -- آخر مرة صارت منتظرة (بتتجدّد لما أحمد يرجّعها للطابور)
  taken_by      text,
  taken_at      timestamptz,
  heartbeat_at  timestamptz,
  progress      text CHECK (progress IS NULL OR length(progress) <= 200),
  attempts      integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  finished_at   timestamptz,
  drive_url     text CHECK (drive_url IS NULL OR (drive_url ~ '^https://[^\s]+$' AND length(drive_url) <= 500)),
  result        text CHECK (result IS NULL OR length(result) <= 1000),
  hand_kind     text CHECK (hand_kind IS NULL OR hand_kind IN ('failed', 'stuck')),  -- فشل بسبب من المنفّذ، أو علق بلا نبضة (الكنس)
  hand_reason   text CHECK (hand_reason IS NULL OR length(hand_reason) <= 300),
  CHECK ((status = 'needs_hand') = (hand_kind IS NOT NULL)),
  hand_at       timestamptz,
  notified_at   timestamptz,
  CHECK ((status = 'done') = (finished_at IS NOT NULL)),
  CHECK (status <> 'running' OR (taken_by IS NOT NULL AND heartbeat_at IS NOT NULL))
);
-- الأخذ: أقدم شغلة منتظرة لدور معيّن
CREATE INDEX job_queue_idx ON job (role, queued_at, id) WHERE status = 'queued';
CREATE INDEX job_fallback_idx ON job (fallback_role, queued_at, id) WHERE status = 'needs_hand' AND fallback_role IS NOT NULL;
-- كنس العالقة
CREATE INDEX job_running_idx ON job (heartbeat_at) WHERE status = 'running';
CREATE INDEX job_recent_idx ON job (put_at DESC);
-- القوائم والعدّادات: الشغلات المفتوحة بفهرس صغير، والقائمة حسب الحالة بترتيبها، وخلصت اليوم بفهرس جزئي (الجدول بيكبر ومش بيتمسح)
CREATE INDEX job_open_idx ON job (status) WHERE status IN ('queued', 'running', 'needs_hand');
CREATE INDEX job_status_recent_idx ON job (status, put_at DESC, id);
CREATE INDEX job_done_idx ON job (finished_at) WHERE status = 'done';
