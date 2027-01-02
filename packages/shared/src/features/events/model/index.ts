import type {
  EVENT_STATUS_VALUES,
  EVENT_TYPE_VALUES,
  PARTICIPATION_MODE_VALUES,
  REGISTRATION_QUESTION_KIND_VALUES,
  REGISTRATION_QUESTION_TOPIC_VALUES,
  REGISTRATION_STATUS_VALUES,
  RSVP_ANSWER_VALUES
} from "../../../shared/enum-values"

export { MAX_SERIES_DATES, WEEKDAYS, type Weekday, weekdayOf, weeklyDates } from "./rehearsal-dates"
export { REHEARSAL_KINDS, type RehearsalKind, rehearsalKind } from "./rehearsal-kind"
export { OFFICIAL_EVENT_TYPES, type OfficialEventType, officialTypeOf } from "./official-types"
export { EVENT_VIOLATIONS, type EventResult, type EventViolation } from "./result"

export type EventType = (typeof EVENT_TYPE_VALUES)[number]
export type EventStatus = (typeof EVENT_STATUS_VALUES)[number]
export type ParticipationMode = (typeof PARTICIPATION_MODE_VALUES)[number]
export type RsvpAnswer = (typeof RSVP_ANSWER_VALUES)[number]
export type RegistrationStatus = (typeof REGISTRATION_STATUS_VALUES)[number]
export type RegistrationQuestionKind = (typeof REGISTRATION_QUESTION_KIND_VALUES)[number]
export type RegistrationQuestionTopic = (typeof REGISTRATION_QUESTION_TOPIC_VALUES)[number]

/** The organiser may override the default. */
export const DEFAULT_PARTICIPATION_MODE: Record<EventType, ParticipationMode> = {
  Rehearsal: "ResponseRequiredStrict",
  Gig: "ResponseRequired",
  Concert: "ResponseRequiredStrict",
  Social: "Registration",
  Rephelg: "Registration",
  Körmöte: "ResponseRequired",
  Booking: "None",
  Meeting: "None",
  Other: "None"
}

/** In the order a picker offers them. */
export const EVENT_TYPES = Object.keys(DEFAULT_PARTICIPATION_MODE) as EventType[]

/** What the ordinary creator offers. Its Rehearsals are the smaller ones. */
export const EVERYDAY_EVENT_TYPES: readonly EventType[] = ["Rehearsal", "Booking", "Meeting", "Other"]

export const PARTICIPATION_MODES: readonly ParticipationMode[] = [
  "None",
  "ResponseRequired",
  "ResponseRequiredStrict",
  "Registration"
]

export const EVENT_STATUSES: readonly EventStatus[] = ["Draft", "Published", "Cancelled"]

export type ExtendedEventType = Extract<EventType, "Rehearsal" | "Gig" | "Social">

export function hasExtension(type: EventType): type is ExtendedEventType {
  return type === "Rehearsal" || type === "Gig" || type === "Social"
}

export function collectsParticipation(mode: ParticipationMode) {
  return mode !== "None"
}

export function collectsResponses(mode: ParticipationMode) {
  return mode === "ResponseRequired" || mode === "ResponseRequiredStrict"
}

export function collectsRegistrations(mode: ParticipationMode) {
  return mode === "Registration"
}

/** In the order the question editor offers them. */
export const REGISTRATION_QUESTION_KINDS: readonly RegistrationQuestionKind[] = [
  "Text",
  "Checkbox",
  "SingleChoice",
  "MultipleChoice"
]

export function hasOptions(kind: RegistrationQuestionKind) {
  return kind === "SingleChoice" || kind === "MultipleChoice"
}

/**
 * Sign-ups and answer edits close at the deadline, or at the start without one; withdrawing stays
 * open until the start.
 */
export function registrationClosesAt(event: { startsAt: Date; respondBy: Date | null }) {
  return event.respondBy ?? event.startsAt
}

/** Maybe only where the Audience need not commit. */
export function answersFor(mode: ParticipationMode): readonly RsvpAnswer[] {
  return mode === "ResponseRequiredStrict" ? ["Yes", "No"] : ["Yes", "No", "Maybe"]
}

/** A Published Event never returns to Draft. */
const STATUS_CHANGES: Record<EventStatus, readonly EventStatus[]> = {
  Draft: ["Published"],
  Published: ["Cancelled"],
  Cancelled: ["Published"]
}

export function statusChangesFrom(status: EventStatus): readonly EventStatus[] {
  return STATUS_CHANGES[status]
}

/** Ascending, with absent values last, as SQL orders them. */
export function byPresentValue(a: string | null, b: string | null) {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a.localeCompare(b, "sv")
}
