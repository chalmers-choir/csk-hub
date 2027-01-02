CREATE TYPE "post_locale" AS ENUM('en', 'sv', 'de');--> statement-breakpoint
CREATE TABLE "post_content" (
	"post_id" uuid,
	"locale" "post_locale",
	"title" text NOT NULL,
	"body" jsonb NOT NULL,
	"search_vector" tsvector GENERATED ALWAYS AS (to_tsvector(case "locale" when 'sv' then 'swedish'::regconfig when 'en' then 'english'::regconfig when 'de' then 'german'::regconfig end, "title") || to_tsvector(case "locale" when 'sv' then 'swedish'::regconfig when 'en' then 'english'::regconfig when 'de' then 'german'::regconfig end, jsonb_path_query_array("body", 'strict $.**.text')::text)) STORED,
	CONSTRAINT "post_content_pkey" PRIMARY KEY("post_id","locale")
);
--> statement-breakpoint
DROP INDEX "post_body_search_idx";--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "original_locale" "post_locale";--> statement-breakpoint
INSERT INTO "post_content" ("post_id","locale","title","body") SELECT "id",'sv',"title","body" FROM "post";--> statement-breakpoint
UPDATE "post" SET "original_locale" = 'sv';--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "original_locale" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "title";--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "body_search";--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "body";--> statement-breakpoint
CREATE INDEX "post_content_search_idx" ON "post_content" USING gin ("search_vector");--> statement-breakpoint
ALTER TABLE "post_content" ADD CONSTRAINT "post_content_post_id_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "post"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_original_content_fkey" FOREIGN KEY ("id", "original_locale") REFERENCES "post_content" ("post_id", "locale") DEFERRABLE INITIALLY DEFERRED;
