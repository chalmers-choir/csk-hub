CREATE TABLE "user_sign_in" (
	"user_id" text PRIMARY KEY,
	"last_signed_in_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_sign_in" ADD CONSTRAINT "user_sign_in_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;