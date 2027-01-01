ALTER TABLE "event" ADD COLUMN "aim_at_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "event_target" ADD COLUMN "voice_capability" voice_division;--> statement-breakpoint
ALTER TABLE "post" ADD COLUMN "aim_at_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "post_target" ADD COLUMN "voice_capability" voice_division;--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_unique";--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_unique" UNIQUE NULLS NOT DISTINCT("event_id","group_id","voice_family","voice_capability");--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_unique";--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_unique" UNIQUE NULLS NOT DISTINCT("post_id","group_id","voice_family","voice_capability");--> statement-breakpoint
ALTER TABLE "event_target" ADD CONSTRAINT "event_target_voice_criterion_check" CHECK ("voice_family" IS NULL OR "voice_capability" IS NULL);--> statement-breakpoint
ALTER TABLE "post_target" ADD CONSTRAINT "post_target_voice_criterion_check" CHECK ("voice_family" IS NULL OR "voice_capability" IS NULL);--> statement-breakpoint
ALTER TABLE "event_target" DROP CONSTRAINT "event_target_not_empty_check", ADD CONSTRAINT "event_target_not_empty_check" CHECK ("group_id" IS NOT NULL OR "voice_family" IS NOT NULL OR "voice_capability" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "post_target" DROP CONSTRAINT "post_target_not_empty_check", ADD CONSTRAINT "post_target_not_empty_check" CHECK ("group_id" IS NOT NULL OR "voice_family" IS NOT NULL OR "voice_capability" IS NOT NULL);