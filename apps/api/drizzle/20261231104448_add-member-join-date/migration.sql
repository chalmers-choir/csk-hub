CREATE TABLE "member_details" (
	"user_id" text PRIMARY KEY,
	"joined_at" date NOT NULL
);
--> statement-breakpoint
ALTER TABLE "member_details" ADD CONSTRAINT "member_details_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;
--> statement-breakpoint
INSERT INTO "member_details" ("user_id", "joined_at")
SELECT u."id", COALESCE(
  MIN(dm."start_date") FILTER (WHERE g."type" = 'choir'),
  ((u."created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Stockholm')::date
)
FROM "user" u
LEFT JOIN "direct_membership" dm ON dm."user_id" = u."id"
LEFT JOIN "group" g ON g."id" = dm."group_id"
GROUP BY u."id", u."created_at";
