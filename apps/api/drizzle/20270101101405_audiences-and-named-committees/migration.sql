-- Edited by hand. Each book committee, and every anniversary committee together, gets a type.
-- A book committee also gets a name that an Admin gives it.
-- PostgreSQL cannot use a new enum value in the transaction that adds it, so the type is rebuilt, and with it
-- everything that compares it or refers to it.
DROP INDEX "group_continuing_singleton_unique";--> statement-breakpoint
ALTER TABLE "group" DROP CONSTRAINT "group_name_policy_check";--> statement-breakpoint
ALTER TABLE "group" DROP CONSTRAINT "group_choir_csk_wide_check";--> statement-breakpoint
ALTER TABLE "group" DROP CONSTRAINT "group_section_in_choir_check";--> statement-breakpoint
ALTER TABLE "group" DROP CONSTRAINT "group_type_group_type_policy_type_fkey";--> statement-breakpoint
ALTER TABLE "position" DROP CONSTRAINT "position_context_type_group_type_policy_type_fkey";--> statement-breakpoint
ALTER TABLE "position_grant" DROP CONSTRAINT "position_grant_group_type_group_type_policy_type_fkey";--> statement-breakpoint
ALTER TABLE "position_grant" DROP CONSTRAINT "position_grant_years_excl";--> statement-breakpoint
ALTER TABLE "position_appointment" DROP CONSTRAINT "position_appointment_position_fkey";--> statement-breakpoint
ALTER TABLE "position_appointment" DROP CONSTRAINT "position_appointment_board_excl";--> statement-breakpoint
ALTER TYPE "group_type" RENAME TO "group_type_without_books";--> statement-breakpoint
CREATE TYPE "group_type" AS ENUM('choir', 'section', 'board', 'gig-group', 'gig-committee', 'social-committee', 'concert-committee', 'recruitment-committee', 'tour-committee', 'nomination-committee', 'web-team', 'parents-meeting', 'archives', 'memorisation-committee', 'green-book-committee', 'black-book-committee', 'anniversary-committee', 'other');--> statement-breakpoint
ALTER TABLE "group" ALTER COLUMN "type" SET DATA TYPE "group_type" USING "type"::text::"group_type";--> statement-breakpoint
ALTER TABLE "group_type_policy" ALTER COLUMN "type" SET DATA TYPE "group_type" USING "type"::text::"group_type";--> statement-breakpoint
ALTER TABLE "position" ALTER COLUMN "context_type" SET DATA TYPE "group_type" USING "context_type"::text::"group_type";--> statement-breakpoint
ALTER TABLE "position_appointment" ALTER COLUMN "context_type" SET DATA TYPE "group_type" USING "context_type"::text::"group_type";--> statement-breakpoint
ALTER TABLE "position_grant" ALTER COLUMN "group_type" SET DATA TYPE "group_type" USING "group_type"::text::"group_type";--> statement-breakpoint
DROP TYPE "group_type_without_books";--> statement-breakpoint
INSERT INTO "group_type_policy" ("type", "scope", "lifetime", "direct_membership") VALUES
  ('green-book-committee', 'csk', 'continuing', 'yes'),
  ('black-book-committee', 'csk', 'continuing', 'yes'),
  ('anniversary-committee', 'csk', 'fluid', 'yes');--> statement-breakpoint
UPDATE "group" SET "name" = 'Utantillkommittén' WHERE "type" = 'memorisation-committee';--> statement-breakpoint
CREATE UNIQUE INDEX "group_continuing_singleton_unique" ON "group" ("type") WHERE "type" = 'parents-meeting' OR ("type" IN ('memorisation-committee', 'green-book-committee', 'black-book-committee') AND "active");--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_name_policy_check" CHECK (
      CASE WHEN "type" IN ('choir', 'gig-group', 'memorisation-committee', 'green-book-committee', 'black-book-committee', 'anniversary-committee', 'other')
        THEN "name" IS NOT NULL AND length(btrim("name")) > 0
        ELSE "name" IS NULL END
    );--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_choir_csk_wide_check" CHECK ("type" <> 'choir' OR "choir_id" IS NULL);--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_section_in_choir_check" CHECK ("type" <> 'section' OR "choir_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_type_group_type_policy_type_fkey" FOREIGN KEY ("type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "position" ADD CONSTRAINT "position_context_type_group_type_policy_type_fkey" FOREIGN KEY ("context_type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_group_type_group_type_policy_type_fkey" FOREIGN KEY ("group_type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_years_excl"
  EXCLUDE USING gist ("position_code" WITH =, "group_type" WITH =, int4range("first_year", "last_year", '[]') WITH &&);--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_position_fkey" FOREIGN KEY ("position_code","context_type") REFERENCES "position"("code","context_type") ON DELETE RESTRICT;--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_board_excl"
  EXCLUDE USING gist ("context_group_id" WITH =, "user_id" WITH =, daterange("start_date", "end_date", '[)') WITH &&)
  WHERE ("context_type" = 'board');--> statement-breakpoint
-- From here on, when an Other Group or a book committee was archived decides who its pateter are. Nobody recorded it
-- for earlier ones, so they count from today.
ALTER TABLE "group" ADD COLUMN "archived_on" date;--> statement-breakpoint
UPDATE "group" SET "archived_on" = CURRENT_DATE WHERE NOT "active";--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_archived_on_check" CHECK ("archived_on" IS NULL OR NOT "active");--> statement-breakpoint
-- Generated: who Posts and Events are for, and who else may see them. Existing ones keep their original rules.
ALTER TABLE "event" ADD COLUMN "audience_membership" jsonb;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "visibility" jsonb;--> statement-breakpoint
ALTER TABLE "event_target" ADD COLUMN "voice_capability" voice_division;--> statement-breakpoint
ALTER TABLE "event_target" ADD COLUMN "past_group_type" "group_type";--> statement-breakpoint
ALTER TABLE "event_target" ADD COLUMN "includes_sitting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "audience_membership" jsonb;--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "visibility" jsonb;--> statement-breakpoint
ALTER TABLE "post_target" ADD COLUMN "voice_capability" voice_division;--> statement-breakpoint
ALTER TABLE "post_target" ADD COLUMN "past_group_type" "group_type";--> statement-breakpoint
ALTER TABLE "post_target" ADD COLUMN "includes_sitting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_unique";--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_unique" UNIQUE NULLS NOT DISTINCT("event_id","group_id","voice_family","voice_capability","past_group_type","includes_sitting");--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_unique";--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_unique" UNIQUE NULLS NOT DISTINCT("post_id","group_id","voice_family","voice_capability","past_group_type","includes_sitting");--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_voice_criterion_check" CHECK ("voice_family" IS NULL OR "voice_capability" IS NULL);--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_past_groups_check" CHECK (CASE WHEN "past_group_type" IS NULL THEN NOT "includes_sitting"
        ELSE num_nonnulls("group_id", "voice_family", "voice_capability") = 0 END);--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_voice_criterion_check" CHECK ("voice_family" IS NULL OR "voice_capability" IS NULL);--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_past_groups_check" CHECK (CASE WHEN "past_group_type" IS NULL THEN NOT "includes_sitting"
        ELSE num_nonnulls("group_id", "voice_family", "voice_capability") = 0 END);--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_not_empty_check", ADD CONSTRAINT "event_target_not_empty_check" CHECK ("group_id" IS NOT NULL OR "voice_family" IS NOT NULL OR "voice_capability" IS NOT NULL OR "past_group_type" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_not_empty_check", ADD CONSTRAINT "post_target_not_empty_check" CHECK ("group_id" IS NOT NULL OR "voice_family" IS NOT NULL OR "voice_capability" IS NOT NULL OR "past_group_type" IS NOT NULL);
