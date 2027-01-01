CREATE TYPE "association_status" AS ENUM('active', 'passive', 'former');--> statement-breakpoint
CREATE TABLE "association_membership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text NOT NULL,
	"status" "association_status" NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	CONSTRAINT "association_membership_period_check" CHECK ("end_date" IS NULL OR "start_date" < "end_date")
);
--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "include_former" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "include_former" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "association_membership_current_unique" ON "association_membership" ("user_id") WHERE "end_date" IS NULL;--> statement-breakpoint
ALTER TABLE "association_membership" ADD CONSTRAINT "association_membership_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_include_former_check" CHECK ("audience_all" or not "include_former");--> statement-breakpoint
-- Added by hand: Drizzle can't express a range exclusion. It keeps a User from having two statuses on one day.
ALTER TABLE "association_membership" ADD CONSTRAINT "association_membership_overlap_excl"
  EXCLUDE USING gist ("user_id" WITH =, daterange("start_date", "end_date", '[)') WITH &&);
