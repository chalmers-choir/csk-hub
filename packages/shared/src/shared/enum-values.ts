// Values of Postgres enums that both the Drizzle schema and the applications use. Changing a list
// changes the database type, so it needs a migration.

export const VOICES = ["S", "A", "T", "B", "S1", "S2", "A1", "A2", "T1", "T2", "B1", "B2"] as const

export const EVENT_TYPE_VALUES = [
  "Rehearsal",
  "Gig",
  "Concert",
  "Social",
  "Rephelg",
  "Körmöte",
  "Booking",
  "Meeting",
  "Other"
] as const

export const EVENT_STATUS_VALUES = ["Draft", "Published", "Cancelled"] as const

export const PARTICIPATION_MODE_VALUES = ["None", "ResponseRequired", "ResponseRequiredStrict", "Registration"] as const

export const RSVP_ANSWER_VALUES = ["Yes", "No", "Maybe"] as const

export const ASSOCIATION_STATUS_VALUES = ["active", "passive", "former"] as const

export const REGISTRATION_STATUS_VALUES = ["Registered", "Waitlisted", "Withdrawn"] as const

export const REGISTRATION_QUESTION_KIND_VALUES = ["Text", "SingleChoice", "MultipleChoice", "Checkbox"] as const

/** The standard Registration questions, which read the same on every form. */
export const REGISTRATION_QUESTION_TOPIC_VALUES = ["food", "drinks", "song"] as const
