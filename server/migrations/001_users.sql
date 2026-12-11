-- أول ترحيل بقاعدة «المشهد» (قاعدة جديدة بالكامل؛ ما بنلمس أي قاعدة قديمة).
-- المستخدمين: أحمد بس بالمرحلة 3. ما في عمود لزبون ولا توكن إعلان (قاعدة النموذج 4).
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner')),
  active        boolean NOT NULL DEFAULT true,
  session_ver   integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lower CHECK (email = lower(btrim(email)) AND email <> '')
);
CREATE UNIQUE INDEX users_email_key ON users (email);
