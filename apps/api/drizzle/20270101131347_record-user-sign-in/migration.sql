CREATE TABLE "user_sign_in" (
	"user_id" text PRIMARY KEY,
	"last_signed_in_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "user_sign_in" ADD CONSTRAINT "user_sign_in_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
-- Added by hand. Whoever could already sign in may have done so before Hub recorded it, so their time is unknown.
INSERT INTO "user_sign_in" ("user_id")
SELECT "id" FROM "user"
WHERE EXISTS (SELECT 1 FROM "account" WHERE "user_id" = "user"."id" AND "password" IS NOT NULL)
	OR EXISTS (SELECT 1 FROM "passkey" WHERE "user_id" = "user"."id");
