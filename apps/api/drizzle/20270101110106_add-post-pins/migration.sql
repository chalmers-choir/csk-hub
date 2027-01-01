ALTER TABLE "post" ADD COLUMN "pinned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_pinned_check" CHECK ("pinned_at" is null or "status" = 'Published');