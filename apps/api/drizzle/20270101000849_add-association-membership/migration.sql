CREATE TYPE "association_status" AS ENUM('active', 'passive', 'former');--> statement-breakpoint
CREATE TABLE "association_membership" (
	"user_id" text PRIMARY KEY,
	"status" "association_status" NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by" text
);
--> statement-breakpoint
ALTER TABLE "association_membership" ADD CONSTRAINT "association_membership_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "association_membership" ADD CONSTRAINT "association_membership_changed_by_user_id_fkey" FOREIGN KEY ("changed_by") REFERENCES "user"("id") ON DELETE SET NULL;