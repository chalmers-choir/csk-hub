UPDATE "event" SET "audience_membership" = '{"active": true, "passive": false, "former": false}' WHERE "aim_at_active";--> statement-breakpoint
UPDATE "post" SET "audience_membership" = '{"active": true, "passive": false, "former": false}' WHERE "aim_at_active";--> statement-breakpoint
ALTER TABLE "event" DROP COLUMN "aim_at_active";--> statement-breakpoint
ALTER TABLE "post" DROP COLUMN "aim_at_active";