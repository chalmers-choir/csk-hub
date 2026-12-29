CREATE TABLE "member_avatar" (
	"user_id" text PRIMARY KEY,
	"file_id" uuid NOT NULL UNIQUE
);
--> statement-breakpoint
ALTER TABLE "member_avatar" ADD CONSTRAINT "member_avatar_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id");--> statement-breakpoint
ALTER TABLE "member_avatar" ADD CONSTRAINT "member_avatar_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");