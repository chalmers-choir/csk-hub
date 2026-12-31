import type {
  EVENT_STATUS_VALUES,
  EVENT_TYPE_VALUES,
  PARTICIPATION_MODE_VALUES,
  RSVP_ANSWER_VALUES
} from "../../../shared/enum-values"

export { MAX_SERIES_DATES, WEEKDAYS, type Weekday, weekdayOf, weeklyDates } from "./rehearsal-dates"
export { REHEARSAL_KINDS, type RehearsalKind, rehearsalKind } from "./rehearsal-kind"
export { EVENT_VIOLATIONS, type EventResult, type EventViolation } from "./result"

export type EventType = (typeof EVENT_TYPE_VALUES)[number]
export type EventStatus = (typeof EVENT_STATUS_VALUES)[number]
export type ParticipationMode = (typeof PARTICIPATION_MODE_VALUES)[number]
export type RsvpAnswer = (typeof RSVP_ANSWER_VALUES)[number]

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
