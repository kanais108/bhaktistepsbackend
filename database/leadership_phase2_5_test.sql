-- Run ONLY against a disposable CI database with a synthetic users fixture.
DO $$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['leadership_care_tasks','leadership_announcements','leadership_inbox_items','leadership_preferences','leadership_zoom_records'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relname=name AND n.nspname='public' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'RLS missing for %',name;
  END IF;
  IF has_table_privilege('anon',format('public.%I',name),'SELECT') OR has_table_privilege('authenticated',format('public.%I',name),'SELECT') OR has_table_privilege('authenticated',format('public.%I',name),'INSERT') THEN
    RAISE EXCEPTION 'Unwanted Data API grants for %',name;
  END IF;
 END LOOP;
END $$;
INSERT INTO public.users(id) VALUES
 ('11111111-1111-4111-8111-111111111111'),
 ('22222222-2222-4222-8222-222222222222'),
 ('33333333-3333-4333-8333-333333333333');
INSERT INTO leadership_care_tasks(owner_id,member_id,category,due_at) VALUES
 ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','Personal meeting',now());
INSERT INTO leadership_announcements(id,owner_id,request_id,title,body) VALUES
 ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111',repeat('a',32),'Test','Synthetic message');
INSERT INTO leadership_inbox_items(announcement_id,user_id) VALUES
 ('44444444-4444-4444-8444-444444444444','22222222-2222-4222-8222-222222222222');
INSERT INTO leadership_preferences(user_id) VALUES('22222222-2222-4222-8222-222222222222');
INSERT INTO leadership_zoom_records(report_id,participant_index,member_id,imported_by,session_day,timezone,minutes) VALUES
 (repeat('a',24),0,'22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','2026-12-24','Europe/London',45);
DO $$
BEGIN
 IF (SELECT push_enabled FROM leadership_preferences LIMIT 1) THEN RAISE EXCEPTION 'Push must be opt-in'; END IF;
 BEGIN
  INSERT INTO leadership_zoom_records(report_id,participant_index,member_id,imported_by,session_day,timezone,minutes) VALUES
   (repeat('a',24),0,'33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','2026-12-24','Europe/London',45);
  RAISE EXCEPTION 'Participant was assigned twice';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO leadership_zoom_records(report_id,participant_index,member_id,imported_by,session_day,timezone,minutes) VALUES
   (repeat('a',24),1,'22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','2026-12-24','Europe/London',45);
  RAISE EXCEPTION 'Member was assigned twice';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO leadership_announcements(owner_id,request_id,title,body) VALUES
   ('11111111-1111-4111-8111-111111111111',repeat('a',32),'Duplicate','Synthetic');
  RAISE EXCEPTION 'Duplicate message was accepted';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
END $$;
DELETE FROM public.users WHERE id='22222222-2222-4222-8222-222222222222';
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM leadership_care_tasks) OR EXISTS(SELECT 1 FROM leadership_zoom_records) OR EXISTS(SELECT 1 FROM leadership_inbox_items) OR EXISTS(SELECT 1 FROM leadership_preferences) THEN
  RAISE EXCEPTION 'Member deletion did not cascade';
 END IF;
END $$;
SELECT 'Leadership schema checks passed' AS result;
