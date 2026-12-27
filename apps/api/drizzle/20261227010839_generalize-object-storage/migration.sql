ALTER TABLE "avatar_object" RENAME TO "stored_object";--> statement-breakpoint
ALTER TABLE "stored_object" RENAME COLUMN "owner" TO "key";--> statement-breakpoint
UPDATE "stored_object" SET "key" = 'avatars/' || "key" || '/' || "version"::text || '.webp';--> statement-breakpoint
ALTER TABLE "stored_object" ADD CONSTRAINT "stored_object_key_key" UNIQUE("key");
