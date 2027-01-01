CREATE TABLE "message_reaction" (
	"message_id" uuid,
	"user_id" text,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_reaction_pkey" PRIMARY KEY("message_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "message" ADD COLUMN "reply_to_sequence" integer;--> statement-breakpoint
CREATE INDEX "message_reaction_user_idx" ON "message_reaction" ("user_id");--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_reply_to_original" FOREIGN KEY ("conversation_id","reply_to_sequence") REFERENCES "message"("conversation_id","sequence");--> statement-breakpoint
ALTER TABLE "message_reaction" ADD CONSTRAINT "message_reaction_message_id_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "message"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message_reaction" ADD CONSTRAINT "message_reaction_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_reply_precedes_check" CHECK ("reply_to_sequence" < "sequence");