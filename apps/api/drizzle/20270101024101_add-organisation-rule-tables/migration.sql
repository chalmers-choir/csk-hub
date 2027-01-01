CREATE TABLE "group_type_policy" (
	"type" "group_type" PRIMARY KEY,
	"scope" text NOT NULL,
	"lifetime" text NOT NULL,
	"direct_membership" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "position" (
	"code" text PRIMARY KEY,
	"context_type" "group_type" NOT NULL,
	"end_policy" text NOT NULL,
	CONSTRAINT "position_code_context_type_unique" UNIQUE("code","context_type")
);
--> statement-breakpoint
CREATE TABLE "position_grant" (
	"position_code" text,
	"group_type" "group_type",
	CONSTRAINT "position_grant_pkey" PRIMARY KEY("position_code","group_type")
);
--> statement-breakpoint
-- Added by hand: the rules as the shared catalogue has them. To change a rule, change the catalogue and its
-- row here in a new migration.
INSERT INTO "group_type_policy" ("type", "scope", "lifetime", "direct_membership") VALUES
  ('choir', 'csk', 'continuing', 'yes'),
  ('section', 'choir', 'continuing', 'placement'),
  ('board', 'csk', 'annual', 'no'),
  ('gig-committee', 'csk', 'annual', 'helpers'),
  ('social-committee', 'csk', 'annual', 'helpers'),
  ('concert-committee', 'csk', 'annual', 'helpers'),
  ('recruitment-committee', 'csk', 'annual', 'helpers'),
  ('tour-committee', 'csk', 'annual', 'helpers'),
  ('nomination-committee', 'csk', 'annual', 'yes'),
  ('web-team', 'csk', 'annual', 'yes'),
  ('archives', 'csk', 'annual', 'yes'),
  ('memorisation-committee', 'csk', 'continuing', 'yes'),
  ('parents-meeting', 'csk', 'continuing', 'no'),
  ('gig-group', 'csk', 'fluid', 'yes'),
  ('other', 'csk', 'fluid', 'yes');
--> statement-breakpoint
INSERT INTO "position" ("code", "context_type", "end_policy") VALUES
  ('ordforande', 'board', 'annual'),
  ('vice-ordforande', 'board', 'annual'),
  ('kassor', 'board', 'annual'),
  ('sekreterare', 'board', 'annual'),
  ('pr-mastare', 'board', 'annual'),
  ('forsta-konsertmastare', 'board', 'annual'),
  ('csk-gigmastare', 'board', 'annual'),
  ('sexmastare', 'board', 'annual'),
  ('sexmastarinna', 'social-committee', 'annual'),
  ('ekonomiskt-ansvarig', 'tour-committee', 'annual'),
  ('dirigent', 'choir', 'fluid'),
  ('notfiskal', 'choir', 'fluid'),
  ('choir-konsertmastare', 'choir', 'annual'),
  ('choir-gigmastare', 'choir', 'annual'),
  ('stamforalder', 'section', 'fluid'),
  ('gigledare', 'gig-group', 'fluid');
--> statement-breakpoint
INSERT INTO "position_grant" ("position_code", "group_type") VALUES
  ('ordforande', 'board'),
  ('vice-ordforande', 'board'),
  ('vice-ordforande', 'recruitment-committee'),
  ('kassor', 'board'),
  ('sekreterare', 'board'),
  ('sekreterare', 'parents-meeting'),
  ('pr-mastare', 'board'),
  ('forsta-konsertmastare', 'board'),
  ('forsta-konsertmastare', 'concert-committee'),
  ('csk-gigmastare', 'board'),
  ('csk-gigmastare', 'gig-committee'),
  ('sexmastare', 'board'),
  ('sexmastare', 'social-committee'),
  ('sexmastarinna', 'social-committee'),
  ('ekonomiskt-ansvarig', 'tour-committee'),
  ('choir-konsertmastare', 'concert-committee'),
  ('choir-gigmastare', 'gig-committee'),
  ('stamforalder', 'parents-meeting');
--> statement-breakpoint
-- Edited by hand: existing appointments get their Position's context. The policy trigger is off meanwhile, so
-- that a period recorded under earlier rules is not checked again.
ALTER TABLE "position_appointment" ADD COLUMN "context_type" "group_type";
--> statement-breakpoint
ALTER TABLE "position_appointment" DISABLE TRIGGER "position_appointment_policy_check";
--> statement-breakpoint
UPDATE "position_appointment" SET "context_type" = "position"."context_type"
  FROM "position" WHERE "position"."code" = "position_appointment"."position_code";
--> statement-breakpoint
ALTER TABLE "position_appointment" ENABLE TRIGGER "position_appointment_policy_check";
--> statement-breakpoint
ALTER TABLE "position_appointment" ALTER COLUMN "context_type" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "group" ADD CONSTRAINT "group_type_group_type_policy_type_fkey" FOREIGN KEY ("type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "position" ADD CONSTRAINT "position_context_type_group_type_policy_type_fkey" FOREIGN KEY ("context_type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_position_fkey" FOREIGN KEY ("position_code","context_type") REFERENCES "position"("code","context_type") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_position_code_position_code_fkey" FOREIGN KEY ("position_code") REFERENCES "position"("code") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_group_type_group_type_policy_type_fkey" FOREIGN KEY ("group_type") REFERENCES "group_type_policy"("type") ON DELETE RESTRICT;
--> statement-breakpoint
-- Added by hand: everything below reads the rule tables, where it used to repeat the catalogue.
ALTER TABLE "position_appointment" DROP CONSTRAINT "position_appointment_board_excl";
--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_board_excl"
  EXCLUDE USING gist ("context_group_id" WITH =, "user_id" WITH =, daterange("start_date", "end_date", '[)') WITH &&)
  WHERE ("context_type" = 'board');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_organisation_group() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE policy "group_type_policy";
BEGIN
  SELECT * INTO policy FROM "group_type_policy" WHERE "type" = NEW.type;
  IF (policy.lifetime = 'annual') <> (NEW.organisation_year IS NOT NULL)
    OR (policy.scope = 'choir') <> (NEW.choir_id IS NOT NULL) THEN
    RAISE check_violation USING CONSTRAINT = 'group_organisation_policy_check';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_position_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE context "group"; definition "position";
BEGIN
  SELECT * INTO context FROM "group" WHERE id = NEW.context_group_id;
  SELECT * INTO definition FROM "position" WHERE code = NEW.position_code;
  IF definition.code IS NULL OR definition.context_type <> context.type THEN
    RAISE check_violation USING CONSTRAINT = 'position_appointment_policy_check';
  END IF;
  NEW.context_type := definition.context_type;
  IF definition.end_policy = 'annual' THEN
    IF NEW.organisation_year IS NULL OR NEW.end_date IS NULL
      OR NEW.start_date < make_date(NEW.organisation_year, 7, 1)
      OR NEW.end_date > make_date(NEW.organisation_year + 1, 7, 1)
      OR (context.organisation_year IS NOT NULL AND context.organisation_year <> NEW.organisation_year) THEN
      RAISE check_violation USING CONSTRAINT = 'position_appointment_annual_check';
    END IF;
  ELSIF NEW.organisation_year IS NOT NULL THEN
    RAISE check_violation USING CONSTRAINT = 'position_appointment_annual_check';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_direct_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target "group"; section_voice text; policy "group_type_policy";
BEGIN
  SELECT * INTO target FROM "group" WHERE id = NEW.group_id;
  SELECT * INTO policy FROM "group_type_policy" WHERE "type" = target.type;
  IF policy.direct_membership = 'no' THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_policy_check';
  END IF;
  IF policy.lifetime = 'annual' AND
    (target.organisation_year IS NULL OR NEW.end_date IS NULL
      OR NEW.start_date < make_date(target.organisation_year, 7, 1)
      OR NEW.end_date > make_date(target.organisation_year + 1, 7, 1)) THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_annual_check';
  END IF;
  IF (target.type IN ('section', 'gig-group')) <> (NEW.voice IS NOT NULL)
    OR (target.type = 'recruitment-committee') <> (NEW.voice_family IS NOT NULL) THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_voice_check';
  END IF;
  IF target.type = 'section' THEN
    SELECT voice::text INTO section_voice FROM section WHERE group_id = target.id;
    IF section_voice IS NULL OR NOT (section_voice = NEW.voice::text OR section_voice = left(NEW.voice::text, 1)) THEN
      RAISE check_violation USING CONSTRAINT = 'direct_membership_voice_check';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DROP FUNCTION organisation_group_policy(text);
--> statement-breakpoint
DROP FUNCTION organisation_position_policy(text);
