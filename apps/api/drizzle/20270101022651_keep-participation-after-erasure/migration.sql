ALTER TABLE "direct_membership" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "position_appointment" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "direct_membership" DROP CONSTRAINT "direct_membership_user_id_user_id_fkey", ADD CONSTRAINT "direct_membership_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "position_appointment" DROP CONSTRAINT "position_appointment_user_id_user_id_fkey", ADD CONSTRAINT "position_appointment_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "direct_membership" ADD CONSTRAINT "direct_membership_erased_check" CHECK ("user_id" IS NOT NULL OR "end_date" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "position_appointment" ADD CONSTRAINT "position_appointment_erased_check" CHECK ("user_id" IS NOT NULL OR "end_date" IS NOT NULL);--> statement-breakpoint
-- Added by hand: clearing the person of an old period must not check it against today's catalogue, or a
-- period recorded under earlier rules would stop its User from being erased.
DROP TRIGGER position_appointment_policy_check ON position_appointment;--> statement-breakpoint
CREATE TRIGGER position_appointment_policy_check
  BEFORE INSERT OR UPDATE OF position_code, context_group_id, organisation_year, start_date, end_date ON position_appointment
  FOR EACH ROW EXECUTE FUNCTION check_position_appointment();--> statement-breakpoint
DROP TRIGGER direct_membership_policy_check ON direct_membership;--> statement-breakpoint
CREATE TRIGGER direct_membership_policy_check
  BEFORE INSERT OR UPDATE OF group_id, start_date, end_date, voice, voice_family ON direct_membership
  FOR EACH ROW EXECUTE FUNCTION check_direct_membership();
