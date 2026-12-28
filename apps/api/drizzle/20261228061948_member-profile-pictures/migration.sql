CREATE TABLE "member_avatar" (
	"user_id" text PRIMARY KEY,
	"file_id" uuid NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE "storage_file" (
	"id" uuid PRIMARY KEY,
	"digest" text NOT NULL,
	"delete_after" timestamp with time zone,
	"live_id" uuid GENERATED ALWAYS AS (case when delete_after is null then id end) STORED UNIQUE,
	"retry_after" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "storage_file_due" ON "storage_file" ("delete_after") WHERE "delete_after" is not null;--> statement-breakpoint
ALTER TABLE "member_avatar" ADD CONSTRAINT "member_avatar_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "member_avatar" ADD CONSTRAINT "member_avatar_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");