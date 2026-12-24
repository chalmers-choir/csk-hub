-- Hub has no real Messages yet, so the ones stored as plain text are cleared, with the copies in their queued deliveries.
DELETE FROM "message";--> statement-breakpoint
DELETE FROM "activity_delivery" WHERE "change"->>'kind' = 'message.created';--> statement-breakpoint
ALTER TABLE "message" DROP CONSTRAINT "message_text_not_blank_check";--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_text_encrypted_check" CHECK ("text" LIKE 'v1.%');