/**
 * Why an Events command was refused. Every rule the module enforces, and every constraint or
 * trigger the database enforces on its behalf, surfaces as one of these rather than as a thrown
 * error. The API answers each with 409 and its code (`title-required` as `TITLE_REQUIRED`).
 */
export const EVENT_VIOLATIONS = [
  "event-not-found",
  "title-required",
  "description-invalid",
  "invalid-date",
  "ends-before-start",
  "call-time-after-start",
  "respond-by-after-start",
  "respond-by-without-participation",
  "participation-mode-locked",
  "status-change-not-allowed",
  "location-not-found",
  "location-archived",
  "location-name-required",
  "location-name-taken",
  "invalid-map-url",
  "organiser-group-not-found",
  "organiser-group-archived",
  "target-group-not-found",
  "target-group-archived",
  "target-empty",
  "target-duplicate",
  "detail-incomplete",
  "user-not-found",
  "not-in-audience",
  "responses-closed",
  "event-started",
  "maybe-not-allowed",
  "absence-reason-required",
  "absence-reason-conflict",
  "reason-only-with-no",
  "absence-reason-not-found",
  "absence-reason-archived",
  "absence-reason-label-required",
  "absence-reason-label-taken",
  "last-day-before-first",
  "date-in-past",
  "no-dates",
  "too-many-dates",
  "series-name-required",
  "not-a-choir",
  "registrations-closed",
  "registration-deadline-passed",
  "not-registered",
  "answer-required",
  "answer-invalid",
  "capacity-invalid",
  "capacity-below-confirmed",
  "question-incomplete",
  "question-answered",
  "option-chosen",
  "no-place-available",
  "not-next-in-queue"
] as const

export type EventViolation = (typeof EVENT_VIOLATIONS)[number]

export type EventResult<T> = { success: true; data: T } | { success: false; error: EventViolation }
