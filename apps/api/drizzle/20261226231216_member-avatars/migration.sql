CREATE TABLE "avatar_object" (
	"version" uuid PRIMARY KEY,
	"owner" text NOT NULL,
	"digest" text NOT NULL,
	"retire_at" timestamp with time zone
);
