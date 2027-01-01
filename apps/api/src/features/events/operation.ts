import type { EventResult, EventViolation } from "@csk-hub/shared/features/events/model"
import type { Database, Transaction } from "@/core/db"

/** Raised inside a command to roll it back; `runEventCommand` turns it into a result. */
export class RuleViolation extends Error {
  constructor(readonly kind: EventViolation) {
    super(kind)
    this.name = "RuleViolation"
  }
}

/**
 * Constraints and triggers the database checks on the module's behalf, and the rule each one
 * stands for. The triggers name a constraint when they raise, so they map the same way. A race
 * between two commands ends here rather than in a raw constraint error.
 */
const CONSTRAINT_VIOLATIONS: Record<string, EventViolation> = {
  event_title_not_blank_check: "title-required",
  event_series_name_not_blank_check: "series-name-required",
  event_period_check: "ends-before-start",
  event_call_time_check: "call-time-after-start",
  event_respond_by_check: "respond-by-after-start",
  event_respond_by_mode_check: "respond-by-without-participation",
  event_participation_mode_change_check: "participation-mode-locked",
  event_location_id_location_id_fk: "location-not-found",
  event_organiser_group_id_group_id_fk: "organiser-group-not-found",
  event_detail_event_id_event_id_fk: "event-not-found",
  event_detail_label_not_blank_check: "detail-incomplete",
  event_include_former_check: "audience-choice-required",
  event_target_event_id_event_id_fk: "event-not-found",
  event_target_group_id_group_id_fk: "target-group-not-found",
  event_target_voice_criterion_check: "target-voice-conflict",
  event_target_not_empty_check: "target-empty",
  event_target_unique: "target-duplicate",
  rehearsal_event_id_type_event_id_type_fk: "event-not-found",
  rehearsal_leader_user_id_user_id_fk: "user-not-found",
  gig_event_id_type_event_id_type_fk: "event-not-found",
  gig_responsible_user_id_user_id_fk: "user-not-found",
  social_event_event_id_type_event_id_type_fk: "event-not-found",
  location_name_active_unique: "location-name-taken",
  location_name_not_blank_check: "location-name-required",
  absence_reason_label_active_unique: "absence-reason-label-taken",
  absence_reason_label_not_blank_check: "absence-reason-label-required",
  event_response_mode_check: "responses-closed",
  event_response_strict_check: "absence-reason-required",
  event_response_one_reason_check: "absence-reason-conflict",
  event_response_reason_only_with_no_check: "reason-only-with-no",
  event_response_event_id_event_id_fk: "event-not-found",
  event_response_user_id_user_id_fk: "user-not-found",
  event_response_absence_reason_id_absence_reason_id_fk: "absence-reason-not-found",
  event_registration_capacity_check: "capacity-invalid",
  event_registration_mode_check: "registrations-closed",
  event_registration_question_mode_check: "participation-mode-locked",
  event_registration_question_event_topic_unique: "question-incomplete",
  event_registration_question_label_not_blank_check: "question-incomplete",
  event_registration_question_option_label_not_blank_check: "question-incomplete",
  event_registration_answer_question_fk: "question-answered",
  event_registration_answer_choice_option_fk: "option-chosen",
  event_registration_answer_question_check: "answer-invalid"
}

function violationOf(error: unknown): EventViolation | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (current instanceof RuleViolation) return current.kind
    const constraint = (current as { constraint?: unknown }).constraint
    if (typeof constraint === "string" && constraint in CONSTRAINT_VIOLATIONS) return CONSTRAINT_VIOLATIONS[constraint]
  }
  return undefined
}

/**
 * Runs one command atomically. Given a transaction, it nests as a savepoint, so a refused command
 * leaves the caller's transaction usable.
 */
export async function runEventCommand<T>(
  database: Database,
  command: (tx: Transaction) => Promise<T>
): Promise<EventResult<T>> {
  try {
    return { success: true, data: await database.transaction(command) }
  } catch (error) {
    const kind = violationOf(error)
    if (kind) return { success: false, error: kind }
    throw error
  }
}

export function optionalText(value: string | null | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}
