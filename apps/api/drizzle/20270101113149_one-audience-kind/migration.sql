-- Edited by hand, down to the first DROP. Old Targets that named two things, or a Voice family, go rather than widen,
-- and what said nothing of membership or visibility reaches the fewest.
-- The unique constraints go with the dropped columns.
UPDATE "event" SET "audience_all" = false, "include_former" = false WHERE "audience_all" AND EXISTS (SELECT 1 FROM "event_target" WHERE "event_id" = "event"."id");--> statement-breakpoint
DELETE FROM "event_target" WHERE "voice_family" IS NOT NULL OR num_nonnulls("group_id", "voice_capability", "past_group_type") <> 1;--> statement-breakpoint
UPDATE "event" SET "audience_membership" = '{"active":true,"passive":false,"former":false}' WHERE "audience_membership" IS NULL;--> statement-breakpoint
UPDATE "event" SET "visibility" = '{"csk":false,"choirs":[],"active":true,"passive":true,"former":false}' WHERE "visibility" IS NULL;--> statement-breakpoint
UPDATE "post" SET "audience_all" = false, "include_former" = false WHERE "audience_all" AND EXISTS (SELECT 1 FROM "post_target" WHERE "post_id" = "post"."id");--> statement-breakpoint
DELETE FROM "post_target" WHERE "voice_family" IS NOT NULL OR num_nonnulls("group_id", "voice_capability", "past_group_type") <> 1;--> statement-breakpoint
UPDATE "post" SET "audience_membership" = '{"active":true,"passive":false,"former":false}' WHERE "audience_membership" IS NULL;--> statement-breakpoint
UPDATE "post" SET "visibility" = '{"csk":false,"choirs":[],"active":true,"passive":true,"former":false}' WHERE "visibility" IS NULL;--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_not_empty_check";--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_voice_criterion_check";--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_past_groups_check";--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_not_empty_check";--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_voice_criterion_check";--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_past_groups_check";--> statement-breakpoint
ALTER TABLE "post" DROP CONSTRAINT "post_include_former_check";--> statement-breakpoint
ALTER TABLE "event" DROP CONSTRAINT "event_include_former_check";--> statement-breakpoint
ALTER TABLE "event_target" DROP COLUMN "voice_family";--> statement-breakpoint
ALTER TABLE "post_target" DROP COLUMN "voice_family";--> statement-breakpoint
ALTER TABLE "event" DROP COLUMN "include_former";--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "include_former";--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "audience_membership" SET DEFAULT '{"active":true,"passive":false,"former":false}';--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "audience_membership" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "visibility" SET DEFAULT '{"csk":false,"choirs":[],"active":true,"passive":true,"former":false}';--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "visibility" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "audience_membership" SET DEFAULT '{"active":true,"passive":false,"former":false}';--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "audience_membership" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "visibility" SET DEFAULT '{"csk":false,"choirs":[],"active":true,"passive":true,"former":false}';--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "visibility" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_unique" UNIQUE NULLS NOT DISTINCT("event_id","group_id","voice_capability","past_group_type","includes_sitting");--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_unique" UNIQUE NULLS NOT DISTINCT("post_id","group_id","voice_capability","past_group_type","includes_sitting");--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_one_criterion_check" CHECK (num_nonnulls("group_id", "voice_capability", "past_group_type") = 1);--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_includes_sitting_check" CHECK ("past_group_type" IS NOT NULL OR NOT "includes_sitting");--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_one_criterion_check" CHECK (num_nonnulls("group_id", "voice_capability", "past_group_type") = 1);--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_includes_sitting_check" CHECK ("past_group_type" IS NOT NULL OR NOT "includes_sitting");