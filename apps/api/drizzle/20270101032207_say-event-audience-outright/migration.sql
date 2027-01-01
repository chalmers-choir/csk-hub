ALTER TABLE "event" ADD COLUMN "audience_all" boolean;--> statement-breakpoint
-- Until now an Event without Targets was for everyone in CSK. Former members never counted beside Targets, so
-- clearing that choice there changes nobody's access.
UPDATE "event" SET
  "audience_all" = NOT EXISTS (SELECT 1 FROM "event_target" WHERE "event_target"."event_id" = "event"."id"),
  "include_former" = "include_former" AND NOT EXISTS (SELECT 1 FROM "event_target" WHERE "event_target"."event_id" = "event"."id");--> statement-breakpoint
ALTER TABLE "event" ALTER COLUMN "audience_all" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_include_former_check" CHECK ("audience_all" or not "include_former");
