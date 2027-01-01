CREATE TABLE "application_notification_preference" (
	"user_id" text,
	"application" text,
	"categories" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "application_notification_preference_pkey" PRIMARY KEY("user_id","application")
);
--> statement-breakpoint
ALTER TABLE "activity_delivery" ADD COLUMN "deduplication_key" text;--> statement-breakpoint
ALTER TABLE "activity_delivery" ADD CONSTRAINT "activity_delivery_deduplication_unique" UNIQUE("user_id","deduplication_key");--> statement-breakpoint
ALTER TABLE "application_notification_preference" ADD CONSTRAINT "application_notification_preference_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;