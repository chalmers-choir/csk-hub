CREATE TABLE "choir_placement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" text,
	"choir_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	CONSTRAINT "choir_placement_erased_check" CHECK ("user_id" IS NOT NULL OR "end_date" IS NOT NULL),
	CONSTRAINT "choir_placement_period_check" CHECK ("end_date" IS NULL OR "end_date" > "start_date")
);
--> statement-breakpoint
CREATE TABLE "voice_period" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"placement_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"section_id" uuid,
	"voice" voice_division,
	CONSTRAINT "voice_period_voice_check" CHECK (("section_id" IS NULL) = ("voice" IS NULL))
);
--> statement-breakpoint
CREATE INDEX "choir_placement_choir_idx" ON "choir_placement" ("choir_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "voice_period_start_unique" ON "voice_period" ("placement_id","start_date");
--> statement-breakpoint
CREATE INDEX "voice_period_section_idx" ON "voice_period" ("section_id");
--> statement-breakpoint
ALTER TABLE "choir_placement" ADD CONSTRAINT "choir_placement_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE "choir_placement" ADD CONSTRAINT "choir_placement_choir_id_choir_group_id_fkey" FOREIGN KEY ("choir_id") REFERENCES "choir"("group_id") ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE "voice_period" ADD CONSTRAINT "voice_period_placement_id_choir_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "choir_placement"("id") ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE "voice_period" ADD CONSTRAINT "voice_period_section_id_section_group_id_fkey" FOREIGN KEY ("section_id") REFERENCES "section"("group_id") ON DELETE RESTRICT;
--> statement-breakpoint
-- From here on by hand, apart from the last three statements. Everything stored about Choirs and Sections moves
-- from direct_membership to choir_placement and voice_period. A row that fits neither stops the migration.
LOCK TABLE direct_membership, position_appointment IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
ALTER TABLE choir_placement ADD CONSTRAINT choir_placement_overlap_excl
  EXCLUDE USING gist (choir_id WITH =, user_id WITH =, daterange(start_date, end_date, '[)') WITH &&);
--> statement-breakpoint
-- Everyone's Memberships of Choirs and Sections before the move.
CREATE TEMP TABLE choir_days_before ON COMMIT DROP AS
  SELECT m.user_id, m.group_id, m.voice::text AS voice, range_agg(daterange(m.start_date, m.end_date, '[)')) AS days
  FROM direct_membership m JOIN "group" g ON g.id = m.group_id
  WHERE m.user_id IS NOT NULL AND g.type IN ('choir', 'section')
  GROUP BY 1, 2, 3;
--> statement-breakpoint
INSERT INTO choir_placement (id, user_id, choir_id, start_date, end_date)
  SELECT m.id, m.user_id, m.group_id, m.start_date, m.end_date
  FROM direct_membership m JOIN "group" g ON g.id = m.group_id
  WHERE g.type = 'choir';
--> statement-breakpoint
-- Each Section Membership with the placements it lies in. After Erasure nothing says whose it was, so it has to
-- lie within one erased placement.
CREATE TEMP TABLE sung ON COMMIT DROP AS
  SELECT m.id, p.id AS placement_id, p.end_date AS placement_end, m.group_id AS section_id, m.voice,
    greatest(m.start_date, p.start_date) AS start_date,
    upper(daterange(m.start_date, m.end_date, '[)') * daterange(p.start_date, p.end_date, '[)')) AS end_date,
    m.start_date AS membership_start
  FROM direct_membership m
  JOIN "group" g ON g.id = m.group_id AND g.type = 'section'
  JOIN choir_placement p ON p.choir_id = g.choir_id AND CASE WHEN m.user_id IS NULL
    THEN p.user_id IS NULL AND daterange(p.start_date, p.end_date, '[)') @> daterange(m.start_date, m.end_date, '[)')
    ELSE p.user_id = m.user_id AND daterange(p.start_date, p.end_date, '[)') && daterange(m.start_date, m.end_date, '[)')
    END;
--> statement-breakpoint
DO $$
DECLARE misfits text;
BEGIN
  SELECT string_agg(m.id::text, ', ') INTO misfits
  FROM direct_membership m
  JOIN "group" g ON g.id = m.group_id AND g.type = 'section'
  LEFT JOIN LATERAL (
    SELECT range_agg(daterange(p.start_date, p.end_date, '[)')) AS days FROM choir_placement p
    WHERE p.choir_id = g.choir_id AND p.user_id = m.user_id
  ) choir ON true
  WHERE m.user_id IS NOT NULL
    AND NOT coalesce(choir.days @> daterange(m.start_date, m.end_date, '[)'), false);
  IF misfits IS NOT NULL THEN
    RAISE EXCEPTION 'Section Memberships outside their singer''s Membership of the Choir: %', misfits
      USING HINT = 'Correct them in the member''s history, then migrate again.';
  END IF;

  SELECT string_agg(m.id::text, ', ') INTO misfits
  FROM direct_membership m JOIN "group" g ON g.id = m.group_id AND g.type = 'section'
  WHERE m.user_id IS NULL AND (SELECT count(*) FROM sung WHERE sung.id = m.id) <> 1;
  IF misfits IS NOT NULL THEN
    RAISE EXCEPTION 'Erased Section Memberships that fit no erased Choir Membership, or several: %', misfits
      USING HINT = 'Decide which Choir Membership each belongs to. Nothing in the database says so.';
  END IF;

  SELECT string_agg(DISTINCT a.id::text, ', ') INTO misfits
  FROM sung a JOIN sung b ON b.placement_id = a.placement_id AND (b.id, b.start_date) <> (a.id, a.start_date)
    AND daterange(a.start_date, a.end_date, '[)') && daterange(b.start_date, b.end_date, '[)');
  IF misfits IS NOT NULL THEN
    RAISE EXCEPTION 'Memberships of two Sections of one Choir at once: %', misfits
      USING HINT = 'Correct them in the member''s history, then migrate again.';
  END IF;
END $$;
--> statement-breakpoint
INSERT INTO voice_period (id, placement_id, start_date, section_id, voice)
  SELECT CASE WHEN start_date = membership_start THEN id ELSE gen_random_uuid() END,
    placement_id, start_date, section_id, voice
  FROM sung;
--> statement-breakpoint
-- Where a singer stayed in the Choir without a Section, the Voice ends with a period that has none.
INSERT INTO voice_period (placement_id, start_date)
  SELECT sung.placement_id, sung.end_date
  FROM sung
  WHERE sung.end_date IS NOT NULL
    AND sung.end_date IS DISTINCT FROM sung.placement_end
    AND NOT EXISTS (
      SELECT FROM sung following
      WHERE following.placement_id = sung.placement_id AND following.start_date = sung.end_date);
--> statement-breakpoint
-- Entries in the change log stay as they are: they say what a record held in words that fit both tables, and the
-- moved records keep their ids.
DELETE FROM direct_membership m USING "group" g WHERE g.id = m.group_id AND g.type IN ('choir', 'section');
--> statement-breakpoint
-- Nobody gains or loses a day in a Choir or Section.
DO $$
DECLARE differences bigint;
BEGIN
  WITH voices AS (
    SELECT p.user_id, v.section_id, v.voice, v.start_date,
      coalesce(lead(v.start_date) OVER (PARTITION BY v.placement_id ORDER BY v.start_date), p.end_date) AS end_date
    FROM voice_period v JOIN choir_placement p ON p.id = v.placement_id
  ), periods AS (
    SELECT user_id, choir_id AS group_id, NULL AS voice, start_date, end_date FROM choir_placement
    UNION ALL
    SELECT user_id, section_id, voice::text, start_date, end_date FROM voices WHERE section_id IS NOT NULL
  ), after AS (
    SELECT user_id, group_id, voice, range_agg(daterange(start_date, end_date, '[)')) AS days
    FROM periods WHERE user_id IS NOT NULL GROUP BY 1, 2, 3
  )
  SELECT count(*) INTO differences
  FROM choir_days_before b
  FULL JOIN after a ON a.user_id = b.user_id AND a.group_id = b.group_id AND a.voice IS NOT DISTINCT FROM b.voice
  WHERE a.days IS DISTINCT FROM b.days;
  IF differences > 0 THEN
    RAISE EXCEPTION '% Choir or Section Memberships would change', differences;
  END IF;
END $$;
--> statement-breakpoint
DROP TABLE choir_days_before, sung;
--> statement-breakpoint
-- A Choir takes placements alone.
UPDATE group_type_policy SET direct_membership = 'placement' WHERE type = 'choir';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION check_direct_membership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target "group"; policy "group_type_policy";
BEGIN
  SELECT * INTO target FROM "group" WHERE id = NEW.group_id;
  SELECT * INTO policy FROM "group_type_policy" WHERE "type" = target.type;
  IF policy.direct_membership IN ('no', 'placement') THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_policy_check';
  END IF;
  IF policy.lifetime = 'annual' AND
    (target.organisation_year IS NULL OR NEW.end_date IS NULL
      OR NEW.start_date < make_date(target.organisation_year, 7, 1)
      OR NEW.end_date > make_date(target.organisation_year + 1, 7, 1)) THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_annual_check';
  END IF;
  IF (target.type = 'gig-group') <> (NEW.voice IS NOT NULL)
    OR (target.type = 'recruitment-committee') <> (NEW.voice_family IS NOT NULL) THEN
    RAISE check_violation USING CONSTRAINT = 'direct_membership_voice_check';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- A Voice begins within its placement, in a Section of that Choir that sings it. Locking the placement keeps its
-- dates from changing meanwhile.
CREATE FUNCTION check_voice_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE placement choir_placement;
BEGIN
  SELECT * INTO placement FROM choir_placement WHERE id = NEW.placement_id FOR SHARE;
  IF NEW.start_date < placement.start_date OR NEW.start_date >= placement.end_date THEN
    RAISE check_violation USING CONSTRAINT = 'voice_period_range_check';
  END IF;
  IF NEW.section_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM section s JOIN "group" g ON g.id = s.group_id
    WHERE s.group_id = NEW.section_id AND g.choir_id = placement.choir_id
      AND s.voice::text IN (NEW.voice::text, left(NEW.voice::text, 1))) THEN
    RAISE check_violation USING CONSTRAINT = 'voice_period_section_check';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER voice_period_check BEFORE INSERT OR UPDATE ON voice_period
  FOR EACH ROW EXECUTE FUNCTION check_voice_period();
--> statement-breakpoint
CREATE FUNCTION check_choir_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM voice_period
    WHERE placement_id = NEW.id AND (start_date < NEW.start_date OR start_date >= NEW.end_date)) THEN
    RAISE check_violation USING CONSTRAINT = 'voice_period_range_check';
  END IF;
  IF NEW.choir_id <> OLD.choir_id
    AND EXISTS (SELECT FROM voice_period WHERE placement_id = NEW.id AND section_id IS NOT NULL) THEN
    RAISE check_violation USING CONSTRAINT = 'voice_period_section_check';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Not when Erasure clears the person.
CREATE TRIGGER choir_placement_check BEFORE UPDATE OF choir_id, start_date, end_date ON choir_placement
  FOR EACH ROW EXECUTE FUNCTION check_choir_placement();
--> statement-breakpoint
ALTER TABLE "position_appointment" DROP CONSTRAINT "position_appointment_Y2FLUgdKxazO_fkey";
--> statement-breakpoint
DROP INDEX "position_appointment_created_membership_idx";
--> statement-breakpoint
ALTER TABLE "position_appointment" DROP COLUMN "created_membership_id";
