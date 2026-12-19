ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'kirtan';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'seva';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'retreat';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'spiritual_class';
-- Additive event schema; existing rows are retained.
ALTER TABLE "events" ADD COLUMN "featured" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "events" ADD COLUMN "meeting_url" TEXT;
ALTER TABLE "events" ADD COLUMN "series_id" UUID;
CREATE INDEX "events_series_id_idx" ON "events"("series_id");
CREATE TABLE "event_registrations" (
  "event_id" UUID NOT NULL REFERENCES "events"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" VARCHAR(16) NOT NULL CHECK ("status" IN ('going','interested')),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY ("event_id","user_id")
);
CREATE INDEX "event_registrations_user_id_idx" ON "event_registrations"("user_id");
ALTER TABLE "event_registrations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "event_registrations" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "event_registrations" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "event_registrations" FROM authenticated';
  END IF;
END $$;

-- Existing mobile/admin clients authenticate through NestJS; the database owner
-- remains able to access these tables. Prevent Data API bypass of event, membership,
-- role and OTP checks before introducing meeting URLs and RSVP access.
ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "group_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "temples" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "program_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leadership_trees" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailOtp" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "events", "users", "attendance", "group_members", "groups", "temples", "program_members", "program_batches", "leadership_trees", "EmailOtp" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "events", "users", "attendance", "group_members", "groups", "temples", "program_members", "program_batches", "leadership_trees", "EmailOtp" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "events", "users", "attendance", "group_members", "groups", "temples", "program_members", "program_batches", "leadership_trees", "EmailOtp" FROM authenticated';
  END IF;
END $$;
