CREATE TABLE "change_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "change_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"acting_as_id" text,
	"request_id" text NOT NULL,
	"command" text NOT NULL,
	"record_kind" text NOT NULL,
	"record_id" text,
	"subject_user_id" text,
	"group_id" uuid,
	"before" jsonb,
	"after" jsonb
);
--> statement-breakpoint
CREATE INDEX "change_log_subject_user_id_idx" ON "change_log" ("subject_user_id","id");--> statement-breakpoint
CREATE INDEX "change_log_actor_id_idx" ON "change_log" ("actor_id");--> statement-breakpoint
CREATE INDEX "change_log_acting_as_id_idx" ON "change_log" ("acting_as_id");--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_actor_id_user_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_acting_as_id_user_id_fkey" FOREIGN KEY ("acting_as_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_subject_user_id_user_id_fkey" FOREIGN KEY ("subject_user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "change_log" ADD CONSTRAINT "change_log_group_id_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "group"("id") ON DELETE SET NULL;--> statement-breakpoint
-- Added by hand: entries are never rewritten. Erasure reaches them through the foreign keys, whose own
-- triggers make this one run nested.
CREATE FUNCTION refuse_change_log_rewrite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The change log is append-only.';
END;
$$;--> statement-breakpoint
CREATE TRIGGER change_log_append_only
  BEFORE UPDATE OR DELETE ON change_log
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION refuse_change_log_rewrite();
