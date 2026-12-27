CREATE TABLE "stored_object" (
	"version" uuid PRIMARY KEY,
	"key" text NOT NULL UNIQUE,
	"digest" text NOT NULL,
	"retire_at" timestamp with time zone
);
