CREATE TABLE "content_photo" (
	"file_id" uuid PRIMARY KEY,
	"uploader_id" text,
	"expires_at" timestamp with time zone,
	"post_id" uuid,
	"event_id" uuid,
	CONSTRAINT "content_photo_owner_check" CHECK (
      (num_nonnulls("post_id", "event_id") = 1 AND "expires_at" IS NULL AND "uploader_id" IS NULL)
      OR (num_nonnulls("post_id", "event_id") = 0 AND "expires_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "content_photo_post_idx" ON "content_photo" ("post_id");--> statement-breakpoint
CREATE INDEX "content_photo_event_idx" ON "content_photo" ("event_id");--> statement-breakpoint
CREATE INDEX "content_photo_pending_idx" ON "content_photo" ("uploader_id","expires_at") WHERE "expires_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "content_photo" ADD CONSTRAINT "content_photo_file_id_storage_file_live_id_fkey" FOREIGN KEY ("file_id") REFERENCES "storage_file"("live_id");--> statement-breakpoint
ALTER TABLE "content_photo" ADD CONSTRAINT "content_photo_uploader_id_user_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "content_photo" ADD CONSTRAINT "content_photo_post_id_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "post"("id");--> statement-breakpoint
ALTER TABLE "content_photo" ADD CONSTRAINT "content_photo_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id");