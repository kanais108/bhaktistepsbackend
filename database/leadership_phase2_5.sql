-- Review and apply transactionally to the approved Bhakti Steps database.
-- Additive only. Existing migration history is intentionally untouched.
BEGIN;
CREATE TABLE public.leadership_care_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 member_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 category varchar(40) NOT NULL CHECK (category IN ('Personal meeting','Welcome and orientation','Sadhana review','General follow-up')),
 due_at timestamptz NOT NULL, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.leadership_care_tasks(owner_id,due_at);
CREATE TABLE public.leadership_announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 request_id varchar(32) NOT NULL, title varchar(100) NOT NULL, body varchar(600) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), push_sent integer NOT NULL DEFAULT 0,
 push_failed integer NOT NULL DEFAULT 0, push_status varchar(30) NOT NULL DEFAULT 'pending',
 UNIQUE(owner_id,request_id)
);
CREATE INDEX ON public.leadership_announcements(owner_id,created_at);
CREATE TABLE public.leadership_inbox_items (
 announcement_id uuid NOT NULL REFERENCES public.leadership_announcements(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 read_at timestamptz, PRIMARY KEY(announcement_id,user_id)
);
CREATE INDEX ON public.leadership_inbox_items(user_id,read_at);
CREATE TABLE public.leadership_preferences (
 user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
 push_enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE public.leadership_zoom_records (
 report_id varchar(24) NOT NULL, participant_index integer NOT NULL CHECK(participant_index BETWEEN 0 AND 499), member_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 imported_by uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 session_day date NOT NULL, timezone varchar(100) NOT NULL, minutes integer NOT NULL CHECK(minutes BETWEEN 0 AND 1440),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(report_id,member_id), UNIQUE(report_id,participant_index)
);
CREATE INDEX ON public.leadership_zoom_records(member_id,session_day);
-- API access is exclusively through the authenticated NestJS service.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['leadership_care_tasks','leadership_announcements','leadership_inbox_items','leadership_preferences','leadership_zoom_records'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
   EXECUTE format('REVOKE ALL ON public.%I FROM anon',t);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
   EXECUTE format('REVOKE ALL ON public.%I FROM authenticated',t);
  END IF;
 END LOOP;
END $$;
COMMIT;
