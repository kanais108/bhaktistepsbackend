ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'kirtan';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'seva';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'retreat';
ALTER TYPE "EventCategory" ADD VALUE IF NOT EXISTS 'spiritual_class';
-- Additive only. Apply to the isolated test database first.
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
