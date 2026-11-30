-- Additive migration; existing attendance and group tables are unchanged.
CREATE TABLE "book_campaigns" (
 "id" UUID NOT NULL DEFAULT gen_random_uuid(), "name" VARCHAR(200) NOT NULL,
 "start_date" DATE NOT NULL, "end_date" DATE NOT NULL, "is_active" BOOLEAN NOT NULL DEFAULT true,
 "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "book_campaigns_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "book_campaign_dates_check" CHECK ("end_date" >= "start_date")
);
CREATE TABLE "book_catalogue" (
 "id" UUID NOT NULL DEFAULT gen_random_uuid(), "campaign_id" UUID NOT NULL,
 "title" VARCHAR(200) NOT NULL, "language" VARCHAR(80) NOT NULL DEFAULT 'English',
 "is_active" BOOLEAN NOT NULL DEFAULT true, CONSTRAINT "book_catalogue_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "book_catalogue_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "book_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "book_catalogue_campaign_id_title_language_key" ON "book_catalogue"("campaign_id","title","language");
CREATE TABLE "book_distribution_entries" (
 "id" UUID NOT NULL DEFAULT gen_random_uuid(), "campaign_id" UUID NOT NULL, "book_id" UUID NOT NULL,
 "user_id" UUID NOT NULL, "group_id" UUID, "entry_date" DATE NOT NULL, "quantity" INTEGER NOT NULL,
 "notes" VARCHAR(500), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
 CONSTRAINT "book_distribution_entries_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "book_distribution_quantity_check" CHECK ("quantity" BETWEEN 0 AND 100000),
 CONSTRAINT "book_distribution_entries_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "book_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "book_distribution_entries_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "book_catalogue"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "book_distribution_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "book_distribution_entries_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "book_distribution_entries_campaign_id_user_id_book_id_entry_date_key" ON "book_distribution_entries"("campaign_id","user_id","book_id","entry_date");
CREATE INDEX "book_distribution_entries_campaign_id_group_id_entry_date_idx" ON "book_distribution_entries"("campaign_id","group_id","entry_date");
CREATE INDEX "book_distribution_entries_user_id_idx" ON "book_distribution_entries"("user_id");
-- New tables are not exposed through Supabase anonymous/authenticated roles.
ALTER TABLE "book_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "book_catalogue" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "book_distribution_entries" ENABLE ROW LEVEL SECURITY;
INSERT INTO "book_campaigns" ("id","name","start_date","end_date") VALUES
 ('dec20260-0000-4000-8000-000000000001'::uuid,'December Book Marathon 2026','2026-12-01','2026-12-31');
INSERT INTO "book_catalogue" ("campaign_id","title","language") VALUES
 ('dec20260-0000-4000-8000-000000000001'::uuid,'Bhagavad-gita As It Is','English'),
 ('dec20260-0000-4000-8000-000000000001'::uuid,'Srimad Bhagavatam (individual volume)','English'),
 ('dec20260-0000-4000-8000-000000000001'::uuid,'Science of Self-Realization','English'),
 ('dec20260-0000-4000-8000-000000000001'::uuid,'Other books','English');
