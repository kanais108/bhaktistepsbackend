BEGIN;
-- Additive migration: legacy Sadhana values stay intact; new fields are unknown until entered.
ALTER TABLE "sadhana"
  ADD COLUMN "japa_before_6" INTEGER,
  ADD COLUMN "japa_by_10" INTEGER,
  ADD COLUMN "japa_target" INTEGER,
  ADD COLUMN "hearing_prabhupada_minutes" INTEGER,
  ADD COLUMN "hearing_guru_minutes" INTEGER,
  ADD COLUMN "hearing_other_minutes" INTEGER,
  ADD COLUMN "home_arati" BOOLEAN,
  ADD COLUMN "preaching" BOOLEAN,
  ADD COLUMN "mentor_meeting" BOOLEAN,
  ADD COLUMN "festival_feast" BOOLEAN,
  ADD COLUMN "morning_430" BOOLEAN,
  ADD COLUMN "morning_700" BOOLEAN,
  ADD COLUMN "humility_service" BOOLEAN,
  ADD COLUMN "service_category" VARCHAR(50);
ALTER TABLE "sadhana" ADD CONSTRAINT "sadhana_japa_checkpoints_check" CHECK (
 (japa_before_6 IS NULL OR (japa_before_6 >= 0 AND japa_before_6 <= japa_rounds))
 AND (japa_by_10 IS NULL OR (japa_by_10 >= 0 AND japa_by_10 <= japa_rounds))
 AND (japa_before_6 IS NULL OR japa_by_10 IS NULL OR japa_before_6 <= japa_by_10)
 AND (japa_target IS NULL OR japa_target BETWEEN 1 AND 64)
);
ALTER TABLE "sadhana" ADD CONSTRAINT "sadhana_hearing_check" CHECK (
 (hearing_prabhupada_minutes IS NULL OR hearing_prabhupada_minutes BETWEEN 0 AND 1440)
 AND (hearing_guru_minutes IS NULL OR hearing_guru_minutes BETWEEN 0 AND 1440)
 AND (hearing_other_minutes IS NULL OR hearing_other_minutes BETWEEN 0 AND 1440)
);
CREATE TABLE "library_progress" (
 user_id UUID NOT NULL REFERENCES "users"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 book_key VARCHAR(40) NOT NULL, status VARCHAR(20) NOT NULL DEFAULT 'NOT_STARTED',
 position VARCHAR(200), completed_units INTEGER, bookmark_url VARCHAR(500),
 updated_at TIMESTAMPTZ(6) NOT NULL,
 PRIMARY KEY(user_id,book_key),
 CHECK(status IN ('NOT_STARTED','READING','COMPLETED')),
 CHECK(completed_units IS NULL OR completed_units >= 0)
);
CREATE TABLE "library_reading" (
 user_id UUID NOT NULL REFERENCES "users"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 book_key VARCHAR(40) NOT NULL, entry_date DATE NOT NULL, minutes INTEGER NOT NULL CHECK(minutes BETWEEN 0 AND 1440),
 updated_at TIMESTAMPTZ(6) NOT NULL, PRIMARY KEY(user_id,book_key,entry_date)
);
CREATE INDEX "library_reading_user_id_entry_date_idx" ON "library_reading"(user_id,entry_date);
-- The app accesses devotional data through the authenticated NestJS API only.
ALTER TABLE "sadhana" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_progress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "library_reading" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON "sadhana","library_progress","library_reading" FROM anon; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON "sadhana","library_progress","library_reading" FROM authenticated; END IF;
END $$;
COMMIT;
