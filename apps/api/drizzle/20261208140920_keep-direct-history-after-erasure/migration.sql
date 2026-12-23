ALTER TABLE "direct_conversation" DROP CONSTRAINT "direct_conversation_first_member_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "direct_conversation" DROP CONSTRAINT "direct_conversation_second_member_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "direct_conversation" ALTER COLUMN "first_member_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "direct_conversation" ALTER COLUMN "second_member_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "direct_conversation" ADD CONSTRAINT "direct_conversation_first_member_id_user_id_fkey" FOREIGN KEY ("first_member_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "direct_conversation" ADD CONSTRAINT "direct_conversation_second_member_id_user_id_fkey" FOREIGN KEY ("second_member_id") REFERENCES "user"("id") ON DELETE SET NULL;