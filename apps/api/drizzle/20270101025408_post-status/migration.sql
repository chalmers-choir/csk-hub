CREATE TYPE "post_status" AS ENUM('Draft', 'Published', 'Recalled', 'Discarded');--> statement-breakpoint
ALTER TABLE "post" DROP CONSTRAINT "post_discarded_draft_check";--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "status" "post_status" DEFAULT 'Draft'::"post_status" NOT NULL;--> statement-breakpoint
-- Added by hand: work out the status that the dates and the publisher implied. Posts published before
-- first_published_at existed were never given one.
UPDATE "post" SET "first_published_at" = "published_at" WHERE "first_published_at" IS NULL AND "published_at" IS NOT NULL;--> statement-breakpoint
UPDATE "post" SET "status" = CASE
  WHEN "discarded_at" IS NOT NULL THEN 'Discarded'::"post_status"
  WHEN "published_at" IS NOT NULL THEN 'Published'::"post_status"
  WHEN "publisher_group_id" IS NOT NULL AND "first_published_at" IS NOT NULL THEN 'Recalled'::"post_status"
  ELSE 'Draft'::"post_status"
END;--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "last_editor_recorded";--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_published_check" CHECK (("status" = 'Published') = ("published_at" is not null));--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_discarded_check" CHECK (("status" = 'Discarded') = ("discarded_at" is not null));--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_first_published_check" CHECK ("status" <> 'Published' or "first_published_at" is not null);--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_recalled_check" CHECK ("status" = 'Published' or ("status" = 'Recalled') = ("publisher_group_id" is not null and "first_published_at" is not null));
