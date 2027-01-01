DROP INDEX "post_target_post_idx";--> statement-breakpoint
ALTER TABLE "post" ALTER COLUMN "audience_all" DROP DEFAULT;