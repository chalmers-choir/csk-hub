ALTER TABLE "position_grant" DROP CONSTRAINT "position_grant_pkey";--> statement-breakpoint
-- Added by hand: the columns stay required without the primary key.
ALTER TABLE "position_grant" ALTER COLUMN "position_code" SET NOT NULL, ALTER COLUMN "group_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "position" ADD COLUMN "first_year" integer;--> statement-breakpoint
ALTER TABLE "position" ADD COLUMN "last_year" integer;--> statement-breakpoint
ALTER TABLE "position_grant" ADD COLUMN "first_year" integer;--> statement-breakpoint
ALTER TABLE "position_grant" ADD COLUMN "last_year" integer;--> statement-breakpoint
ALTER TABLE "position" ADD CONSTRAINT "position_years_check" CHECK ("first_year" BETWEEN 1000 AND 9998 AND "last_year" BETWEEN 1000 AND 9998 AND "first_year" <= "last_year");--> statement-breakpoint
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_years_check" CHECK ("first_year" BETWEEN 1000 AND 9998 AND "last_year" BETWEEN 1000 AND 9998 AND "first_year" <= "last_year");--> statement-breakpoint
-- Added by hand, as Drizzle can't express it: a Group type is granted once at a time. This takes the primary
-- key's place, and existing grants have no limits, so they apply to every year as before.
ALTER TABLE "position_grant" ADD CONSTRAINT "position_grant_years_excl"
  EXCLUDE USING gist ("position_code" WITH =, "group_type" WITH =, int4range("first_year", "last_year", '[]') WITH &&);
--> statement-breakpoint
-- Added by hand: a tenure lies within the years of its Position, if it has any.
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
  IF NEW.start_date < make_date(definition.first_year, 7, 1)
    OR (definition.last_year IS NOT NULL
      AND (NEW.end_date IS NULL OR NEW.end_date > make_date(definition.last_year + 1, 7, 1))) THEN
    RAISE check_violation USING CONSTRAINT = 'position_appointment_years_check';
  END IF;
  RETURN NEW;
END $$;
