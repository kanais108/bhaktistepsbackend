BEGIN;
DO $$ BEGIN
 IF current_database() <> 'bhaktisteps_devotional' OR current_user <> 'bhakti_local' THEN RAISE EXCEPTION 'LOCAL TEST DATABASE ONLY'; END IF;
END $$;
-- The historical group-link migration was not checked into this repository.
-- Repair that gap only in this fresh local database; never run this script on production.
ALTER TABLE program_batches ADD COLUMN IF NOT EXISTS group_id UUID;
CREATE INDEX IF NOT EXISTS program_batches_group_id_idx ON program_batches(group_id);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='program_batches_group_id_fkey' AND conrelid='program_batches'::regclass) THEN
 ALTER TABLE program_batches ADD CONSTRAINT program_batches_group_id_fkey FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE SET NULL ON UPDATE CASCADE;
 END IF;
END $$;
INSERT INTO users(full_name,email,role,is_active,updated_at) VALUES
 ('Local Devotee','devotee@local.invalid','DEVOTEE',true,now()),
 ('Local Facilitator','facilitator@local.invalid','SERVANT_LEADER',true,now()),
 ('Local Circle Leader','circle@local.invalid','CIRCLE_LEADER',true,now())
 ON CONFLICT(email) DO NOTHING;
UPDATE users SET reports_to_user_id=(SELECT id FROM users WHERE email='facilitator@local.invalid'),updated_at=now() WHERE email='devotee@local.invalid' AND reports_to_user_id IS NULL;
UPDATE users SET reports_to_user_id=(SELECT id FROM users WHERE email='circle@local.invalid'),updated_at=now() WHERE email='facilitator@local.invalid' AND reports_to_user_id IS NULL;
COMMIT;
