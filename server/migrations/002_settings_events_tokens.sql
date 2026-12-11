-- المرحلة 4: الإعدادات كصفوف، سجل الأحداث (بس بنضيف عليه)، وتوكنات النظام بصلاحيات ضيّقة.
CREATE TABLE settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  changed_by text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE events (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  actor     text NOT NULL,
  verb      text NOT NULL,
  entity    text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  summary   text NOT NULL DEFAULT ''
);
CREATE INDEX events_at_idx ON events (at DESC);

-- السجل بيُضاف عليه بس: ما في تعديل ولا مسح ولا تفريغ (القاعدة بتمنع، مش العادة).
CREATE FUNCTION events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'events is append-only'; END $$;
CREATE TRIGGER events_no_change BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION events_append_only();
CREATE TRIGGER events_no_truncate BEFORE TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION events_append_only();

-- توكن لكل وكيل. بنخزّن بصمة SHA-256 بس؛ التوكن نفسه بينعرض مرّة وحدة وقت الإنشاء.
CREATE TABLE api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  token_hash   text NOT NULL,
  scopes       text[] NOT NULL CHECK (cardinality(scopes) > 0),
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE UNIQUE INDEX api_tokens_hash_key ON api_tokens (token_hash);
CREATE UNIQUE INDEX api_tokens_name_key ON api_tokens (lower(name)) WHERE active;
