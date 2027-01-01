ALTER TYPE "registration_status" ADD VALUE 'Waitlisted' BEFORE 'Withdrawn';--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "registration_capacity" integer;--> statement-breakpoint
ALTER TABLE "event_registration" DROP COLUMN "comment";--> statement-breakpoint
ALTER TABLE "event_registration" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_registration_capacity_check" CHECK ("registration_capacity" IS NULL OR ("registration_capacity" > 0 AND "participation_mode" = 'Registration'));--> statement-breakpoint
-- Added by hand, because Drizzle cannot express triggers: replaces the function of
-- `event_registration_check` from the events migration. A Registration belongs to an Event in
-- Registration mode, and an active one (Registered or Waitlisted) needs the Event to be Published.
-- Withdrawing is always possible.
CREATE OR REPLACE FUNCTION "event_registration_check"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	event_status "event_status";
	event_mode "participation_mode";
BEGIN
	SELECT e."status", e."participation_mode" INTO event_status, event_mode
	FROM "event" e WHERE e."id" = NEW."event_id" FOR SHARE;
	IF NOT FOUND THEN
		RETURN NEW;
	END IF;

	IF event_mode <> 'Registration' OR (NEW."status" <> 'Withdrawn' AND event_status <> 'Published') THEN
		RAISE EXCEPTION 'Event % takes no Registrations: it is % in mode %.', NEW."event_id", event_status, event_mode
			USING ERRCODE = 'check_violation', TABLE = 'event_registration', CONSTRAINT = 'event_registration_mode_check';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
-- Added by hand: replaces the function of `event_registration_erasure` from the events migration,
-- because a Registration no longer has a comment. Erasure wipes the text answers that could still
-- identify the User.
CREATE OR REPLACE FUNCTION "event_registration_erasure"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	UPDATE "event_registration_answer" SET "text" = NULL WHERE "registration_id" = NEW."id" AND "text" IS NOT NULL;
	RETURN NEW;
END;
$$;
