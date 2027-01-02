CREATE TABLE "comment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"post_id" uuid,
	"event_id" uuid,
	"parent_comment_id" uuid,
	"deleted_at" timestamp with time zone,
	"author_id" text,
	"text" text NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	CONSTRAINT "comment_one_parent" CHECK (num_nonnulls("post_id", "event_id") = 1),
	CONSTRAINT "comment_no_self_reply" CHECK ("parent_comment_id" <> "id"),
	CONSTRAINT "comment_deleted_root" CHECK ("deleted_at" IS NULL OR ("parent_comment_id" IS NULL AND "author_id" IS NULL AND "text" = '' AND "edited_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "comment_reaction" (
	"comment_id" uuid,
	"user_id" text,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comment_reaction_pkey" PRIMARY KEY("comment_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "post_reaction" (
	"post_id" uuid,
	"user_id" text,
	"emoji" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_reaction_pkey" PRIMARY KEY("post_id","user_id","emoji")
);
--> statement-breakpoint
CREATE INDEX "comment_post_idx" ON "comment" ("post_id","parent_comment_id","created_at","id");--> statement-breakpoint
CREATE INDEX "comment_event_idx" ON "comment" ("event_id","parent_comment_id","created_at","id");--> statement-breakpoint
CREATE INDEX "comment_thread_idx" ON "comment" ("parent_comment_id","created_at","id");--> statement-breakpoint
CREATE INDEX "comment_author_idx" ON "comment" ("author_id");--> statement-breakpoint
CREATE INDEX "comment_reaction_user_idx" ON "comment_reaction" ("user_id");--> statement-breakpoint
CREATE INDEX "post_reaction_user_idx" ON "post_reaction" ("user_id");--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_post_id_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "post"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_event_id_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_parent_comment_id_comment_id_fkey" FOREIGN KEY ("parent_comment_id") REFERENCES "comment"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_author_id_user_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "comment_reaction" ADD CONSTRAINT "comment_reaction_comment_id_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comment"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "comment_reaction" ADD CONSTRAINT "comment_reaction_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "post_reaction" ADD CONSTRAINT "post_reaction_post_id_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "post"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "post_reaction" ADD CONSTRAINT "post_reaction_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;