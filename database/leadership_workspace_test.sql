-- Synthetic fixture only. No live member data.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['leadership_checklist_templates','leadership_checklist_records','leadership_team_meetings','leadership_team_attendees'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relname=t AND n.nspname='public' AND c.relrowsecurity) THEN RAISE EXCEPTION 'RLS missing: %',t; END IF;
  IF has_table_privilege('anon',format('public.%I',t),'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',format('public.%I',t),'SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'Unwanted direct access: %',t; END IF;
 END LOOP;
 IF (SELECT count(*) FROM leadership_checklist_templates WHERE kind='initiation')<>1 OR (SELECT jsonb_array_length(items) FROM leadership_checklist_templates WHERE kind='initiation')<>61 THEN RAISE EXCEPTION 'Initiation template has wrong field count'; END IF;
 IF EXISTS(SELECT 1 FROM leadership_checklist_records) THEN RAISE EXCEPTION 'Unexpected sample data'; END IF;
END $$;
INSERT INTO public.users(id) VALUES('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
INSERT INTO leadership_checklist_records(template_id,member_id,scope_key,updated_by,answers,items_snapshot,template_revision)
 SELECT id,'22222222-2222-4222-8222-222222222222','initiation','11111111-1111-4111-8111-111111111111','{"q10":"Yes"}',items,revision FROM leadership_checklist_templates WHERE kind='initiation';
INSERT INTO leadership_team_meetings(id,owner_id,title,agenda,scheduled_at) VALUES('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','Synthetic team meeting','Synthetic agenda',now());
INSERT INTO leadership_team_attendees(meeting_id,user_id,attendance) VALUES('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','present');
DO $$
BEGIN
 BEGIN
  INSERT INTO leadership_checklist_records(template_id,member_id,scope_key,answers,items_snapshot,template_revision)
   SELECT id,'22222222-2222-4222-8222-222222222222','initiation','{}',items,revision FROM leadership_checklist_templates WHERE kind='initiation';
  RAISE EXCEPTION 'Duplicate checklist accepted';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO leadership_team_attendees(meeting_id,user_id,attendance) VALUES('33333333-3333-4333-8333-333333333333','22222222-2222-4222-8222-222222222222','absent');
  RAISE EXCEPTION 'Duplicate attendee accepted';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
END $$;
DELETE FROM public.users WHERE id='22222222-2222-4222-8222-222222222222';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM leadership_checklist_records) OR EXISTS(SELECT 1 FROM leadership_team_attendees) THEN RAISE EXCEPTION 'Member deletion did not cascade'; END IF;
END $$;
SELECT 'Leadership workspace schema checks passed' AS result;
