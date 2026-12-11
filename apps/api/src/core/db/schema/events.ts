import {
  EVENT_STATUS_VALUES,
  EVENT_TYPE_VALUES,
  PARTICIPATION_MODE_VALUES,
  REGISTRATION_QUESTION_KIND_VALUES,
  REGISTRATION_STATUS_VALUES,
  RSVP_ANSWER_VALUES
} from "@csk-hub/shared/shared/enum-values"
import type { JSONContent } from "@tiptap/core"
import { defineRelations, sql } from "drizzle-orm"
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core"
import { user } from "./auth"
import { group } from "./org-structure"
import { voiceFamily } from "./voice"

// Drizzle cannot express triggers, so `drizzle/20261008134757_events/migration.sql` carries these additions written
// by hand, each marked "Hand-written in drizzle/20261008134757_events/migration.sql" here and "Added by hand" there:
//   1. the `event_participation_mode_change_check` trigger and its function
//   2. the `event_response_check` trigger and its function
//   3. the `event_registration_check` trigger and its function
//   4. the `event_registration_question_check` trigger and its function
//   5. the `event_registration_answer_check` trigger and its function
//   6. the `event_response_erasure` and `event_registration_erasure` triggers and their functions
// `drizzle/20261227095854_event-registration-capacity/migration.sql` replaces the function of (3).
// drizzle-kit neither generates nor diffs them. A regenerated migration loses them unless they are
// copied back, and changing one later takes a hand-written migration. The triggers raise errors
// that name a constraint, so callers can map them like any other constraint violation.

export const eventType = pgEnum("event_type", EVENT_TYPE_VALUES)

export const eventStatus = pgEnum("event_status", EVENT_STATUS_VALUES)

// The code branches on every value.
export const participationMode = pgEnum("participation_mode", PARTICIPATION_MODE_VALUES)

export const rsvpAnswer = pgEnum("rsvp_answer", RSVP_ANSWER_VALUES)
export const attendanceStatus = pgEnum("attendance_status", ["Present", "Excused", "Absent"])
export const registrationStatus = pgEnum("registration_status", REGISTRATION_STATUS_VALUES)
export const registrationQuestionKind = pgEnum("registration_question_kind", REGISTRATION_QUESTION_KIND_VALUES)

/** Archived, never deleted. */
export const location = pgTable(
  "location",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    address: text("address"),
    mapUrl: text("map_url"),
    active: boolean("active").default(true).notNull()
  },
  (table) => [
    uniqueIndex("location_name_active_unique")
      .on(table.name)
      .where(sql`${table.active}`),
    check("location_name_not_blank_check", sql`length(btrim(${table.name})) > 0`)
  ]
)

/** Stores no template: each occurrence is its own Event. */
export const eventSeries = pgTable(
  "event_series",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [check("event_series_name_not_blank_check", sql`length(btrim(${table.name})) > 0`)]
)

/**
 * Deleting an Event cascades to everything recorded for it, Responses, Registrations and Attendance
 * included. Only the app asks for confirmation; the database does not refuse.
 */
export const event = pgTable(
  "event",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    type: eventType("type").notNull(),
    status: eventStatus("status").default("Draft").notNull(),
    title: text("title").notNull(),
    // Parsed through the Events document schema before it is written.
    description: jsonb("description").$type<JSONContent>(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    // For all-day events, 00:00 on the day after the last day, in Europe/Stockholm.
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    allDay: boolean("all_day").default(false).notNull(),
    locationId: uuid("location_id").references(() => location.id, { onDelete: "restrict" }),
    // Shown instead of the Location when set.
    locationText: text("location_text"),
    callTime: timestamp("call_time", { withTimezone: true }),
    // Late Responses are accepted and flagged. In Registration mode it closes sign-ups and answer edits.
    respondBy: timestamp("respond_by", { withTimezone: true }),
    // No database default: the app picks one by type, and the organiser may override it.
    // Hand-written in drizzle/20261008134757_events/migration.sql (1): the `event_participation_mode_change_check`
    // trigger rejects a change that would strand Responses, Registrations or Registration
    // questions under a mode that does not collect them.
    participationMode: participationMode("participation_mode").notNull(),
    // Decides who may edit; not the audience.
    organiserGroupId: uuid("organiser_group_id").references(() => group.id, { onDelete: "restrict" }),
    // The most confirmed Registrations; null for no limit.
    registrationCapacity: integer("registration_capacity"),
    seriesId: uuid("series_id").references(() => eventSeries.id, { onDelete: "restrict" }),
    // Null after Erasure.
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    // Lets the extension tables pin their type through a composite foreign key.
    unique("event_id_type_unique").on(table.id, table.type),
    index("event_starts_at_idx").on(table.startsAt),
    index("event_series_id_idx").on(table.seriesId),
    index("event_organiser_group_id_idx").on(table.organiserGroupId),
    check("event_title_not_blank_check", sql`length(btrim(${table.title})) > 0`),
    check("event_period_check", sql`${table.endsAt} > ${table.startsAt}`),
    check("event_call_time_check", sql`${table.callTime} IS NULL OR ${table.callTime} <= ${table.startsAt}`),
    check("event_respond_by_check", sql`${table.respondBy} IS NULL OR ${table.respondBy} <= ${table.startsAt}`),
    check("event_respond_by_mode_check", sql`${table.participationMode} <> 'None' OR ${table.respondBy} IS NULL`),
    check(
      "event_registration_capacity_check",
      sql`${table.registrationCapacity} IS NULL OR (${table.registrationCapacity} > 0 AND ${table.participationMode} = 'Registration')`
    )
  ]
)

export const eventDetail = pgTable(
  "event_detail",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    value: text("value").notNull(),
    sortOrder: integer("sort_order").notNull()
  },
  (table) => [
    index("event_detail_event_id_idx").on(table.eventId),
    check("event_detail_label_not_blank_check", sql`length(btrim(${table.label})) > 0`)
  ]
)

// Each extension table carries a constant `type` and a composite foreign key to `event (id, type)`, so
// it cannot be attached to an Event of another type, nor can the Event's type change while it exists.
// That an Event of the type has its row is the app's job.

export const rehearsal = pgTable(
  "rehearsal",
  {
    eventId: uuid("event_id").primaryKey(),
    type: eventType("type").default("Rehearsal").notNull(),
    // Need not be a member. Null after Erasure.
    leaderUserId: text("leader_user_id").references(() => user.id, { onDelete: "set null" })
  },
  (table) => [
    foreignKey({ columns: [table.eventId, table.type], foreignColumns: [event.id, event.type] }).onDelete("cascade"),
    check("rehearsal_type_check", sql`${table.type} = 'Rehearsal'`)
  ]
)

export const gig = pgTable(
  "gig",
  {
    eventId: uuid("event_id").primaryKey(),
    type: eventType("type").default("Gig").notNull(),
    // Null after Erasure.
    responsibleUserId: text("responsible_user_id").references(() => user.id, { onDelete: "set null" }),
    // An external person, not a User. Personal data about a non-User, to be cleared when no longer
    // needed.
    contactName: text("contact_name"),
    contactDetails: text("contact_details")
  },
  (table) => [
    foreignKey({ columns: [table.eventId, table.type], foreignColumns: [event.id, event.type] }).onDelete("cascade"),
    check("gig_type_check", sql`${table.type} = 'Gig'`)
  ]
)

export const socialEvent = pgTable(
  "social_event",
  {
    eventId: uuid("event_id").primaryKey(),
    type: eventType("type").default("Social").notNull(),
    // Prices vary between members, so there is no amount column.
    costInfo: text("cost_info")
  },
  (table) => [
    foreignKey({ columns: [table.eventId, table.type], foreignColumns: [event.id, event.type] }).onDelete("cascade"),
    check("social_event_type_check", sql`${table.type} = 'Social'`)
  ]
)

/**
 * Several rows are OR'ed; inside a row, the group and the Voice family are AND'ed. An Event with no
 * rows is for everyone in CSK. The audience is computed from these and dated Memberships, never
 * stored.
 */
export const eventTarget = pgTable(
  "event_target",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    groupId: uuid("group_id").references(() => group.id, { onDelete: "restrict" }),
    // A `voice_family` domain column: filters cast it, `${eventTarget.voiceFamily}::voice = 'B'`.
    voiceFamily: voiceFamily("voice_family")
  },
  (table) => [
    unique("event_target_unique").on(table.eventId, table.groupId, table.voiceFamily).nullsNotDistinct(),
    index("event_target_group_id_idx").on(table.groupId),
    check("event_target_not_empty_check", sql`${table.groupId} IS NOT NULL OR ${table.voiceFamily} IS NOT NULL`)
  ]
)

/** Archived, never deleted. */
export const absenceReason = pgTable(
  "absence_reason",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    label: text("label").notNull(),
    active: boolean("active").default(true).notNull()
  },
  (table) => [
    uniqueIndex("absence_reason_label_active_unique")
      .on(table.label)
      .where(sql`${table.active}`),
    check("absence_reason_label_not_blank_check", sql`length(btrim(${table.label})) > 0`)
  ]
)

/**
 * No row means no response yet. A surrogate key lets the row outlive its User.
 *
 * Hand-written in drizzle/20261008134757_events/migration.sql (2): the `event_response_check` trigger accepts a
 * Response only to a Published Event in a response mode (`event_response_mode_check`), and in
 * ResponseRequiredStrict only Yes, or No with a reason (`event_response_strict_check`).
 * Hand-written in drizzle/20261008134757_events/migration.sql (6): Erasure also wipes `comment` and `reasonText`.
 */
export const eventResponse = pgTable(
  "event_response",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    answer: rsvpAnswer("answer").notNull(),
    comment: text("comment"),
    absenceReasonId: uuid("absence_reason_id").references(() => absenceReason.id, { onDelete: "restrict" }),
    reasonText: text("reason_text"),
    // Late when after the Event's `respondBy`.
    respondedAt: timestamp("responded_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    // Erased Users (null) do not collide.
    unique("event_response_event_user_unique").on(table.eventId, table.userId),
    index("event_response_user_id_idx").on(table.userId),
    check("event_response_one_reason_check", sql`${table.absenceReasonId} IS NULL OR ${table.reasonText} IS NULL`),
    check(
      "event_response_reason_only_with_no_check",
      sql`${table.answer} = 'No' OR (${table.absenceReasonId} IS NULL AND ${table.reasonText} IS NULL)`
    )
  ]
)

/**
 * Hand-written in drizzle/20261008134757_events/migration.sql (4): the `event_registration_question_check` trigger
 * accepts a question only on an Event in Registration mode
 * (`event_registration_question_mode_check`).
 */
export const eventRegistrationQuestion = pgTable(
  "event_registration_question",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    kind: registrationQuestionKind("kind").notNull(),
    required: boolean("required").default(false).notNull(),
    sortOrder: integer("sort_order").notNull()
  },
  (table) => [
    index("event_registration_question_event_id_idx").on(table.eventId),
    check("event_registration_question_label_not_blank_check", sql`length(btrim(${table.label})) > 0`)
  ]
)

export const eventRegistrationQuestionOption = pgTable(
  "event_registration_question_option",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    questionId: uuid("question_id").notNull(),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull()
  },
  (table) => [
    // Named here: the generated name exceeds Postgres's 63 characters.
    foreignKey({
      name: "event_registration_question_option_question_fk",
      columns: [table.questionId],
      foreignColumns: [eventRegistrationQuestion.id]
    }).onDelete("cascade"),
    // The target of the composite foreign key that keeps a chosen option within its question.
    unique("event_registration_question_option_question_unique").on(table.questionId, table.id),
    check("event_registration_question_option_label_not_blank_check", sql`length(btrim(${table.label})) > 0`)
  ]
)

/**
 * No row means not signed up, never a No or an absence. Withdrawing keeps the row and its answers.
 * A surrogate key lets the row outlive its User.
 *
 * Hand-written in drizzle/20261227095854_event-registration-capacity/migration.sql, replacing (3) of the events
 * migration: the `event_registration_check` trigger accepts a Registration only on an Event in
 * Registration mode, and an active one (Registered or Waitlisted) only while the Event is Published
 * (`event_registration_mode_check`).
 * Hand-written in drizzle/20261008134757_events/migration.sql (6): Erasure also wipes `comment` and every text answer.
 */
export const eventRegistration = pgTable(
  "event_registration",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    status: registrationStatus("status").default("Registered").notNull(),
    comment: text("comment"),
    // The place in the waitlist queue. Signing up or rejoining sets it; edits and promotions keep it.
    registeredAt: timestamp("registered_at", { withTimezone: true }).defaultNow().notNull(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    // Set when withdrawn after the sign-up deadline in force then; a later deadline keeps it.
    withdrawnAfterDeadline: boolean("withdrawn_after_deadline").default(false).notNull()
  },
  (table) => [
    // Erased Users (null) do not collide.
    unique("event_registration_event_user_unique").on(table.eventId, table.userId),
    index("event_registration_user_id_idx").on(table.userId),
    index("event_registration_queue_idx").on(table.eventId, table.status, table.registeredAt),
    check(
      "event_registration_withdrawn_check",
      sql`(${table.status} = 'Withdrawn') = (${table.withdrawnAt} IS NOT NULL)`
    )
  ]
)

/**
 * That an answer fits its question's kind is the app's job.
 *
 * Hand-written in drizzle/20261008134757_events/migration.sql (5): the `event_registration_answer_check` trigger
 * requires the question to belong to the Registration's Event
 * (`event_registration_answer_question_check`).
 */
export const eventRegistrationAnswer = pgTable(
  "event_registration_answer",
  {
    registrationId: uuid("registration_id").notNull(),
    questionId: uuid("question_id").notNull(),
    text: text("text"),
    checked: boolean("checked")
  },
  (table) => [
    // The keys are named here: the generated names exceed Postgres's 63 characters.
    primaryKey({ name: "event_registration_answer_pk", columns: [table.registrationId, table.questionId] }),
    foreignKey({
      name: "event_registration_answer_registration_fk",
      columns: [table.registrationId],
      foreignColumns: [eventRegistration.id]
    }).onDelete("cascade"),
    // Once answered, a question can be relabelled but not deleted. No action rather than restrict:
    // it is checked at the end of the statement, so deleting the whole Event, which removes the
    // answers along with the questions, still goes through.
    foreignKey({
      name: "event_registration_answer_question_fk",
      columns: [table.questionId],
      foreignColumns: [eventRegistrationQuestion.id]
    }).onDelete("no action"),
    index("event_registration_answer_question_id_idx").on(table.questionId),
    check("event_registration_answer_one_value_check", sql`${table.text} IS NULL OR ${table.checked} IS NULL`)
  ]
)

export const eventRegistrationAnswerChoice = pgTable(
  "event_registration_answer_choice",
  {
    registrationId: uuid("registration_id").notNull(),
    questionId: uuid("question_id").notNull(),
    optionId: uuid("option_id").notNull()
  },
  (table) => [
    primaryKey({
      name: "event_registration_answer_choice_pk",
      columns: [table.registrationId, table.questionId, table.optionId]
    }),
    foreignKey({
      name: "event_registration_answer_choice_answer_fk",
      columns: [table.registrationId, table.questionId],
      foreignColumns: [eventRegistrationAnswer.registrationId, eventRegistrationAnswer.questionId]
    }).onDelete("cascade"),
    // The option belongs to the answered question, and once chosen is not deleted; no action for
    // the same reason as `event_registration_answer_question_fk`.
    foreignKey({
      name: "event_registration_answer_choice_option_fk",
      columns: [table.questionId, table.optionId],
      foreignColumns: [eventRegistrationQuestionOption.questionId, eventRegistrationQuestionOption.id]
    }).onDelete("no action"),
    index("event_registration_answer_choice_option_idx").on(table.questionId, table.optionId)
  ]
)

/** No row means not recorded, never Absent. Independent of the Response or Registration. */
export const eventAttendance = pgTable(
  "event_attendance",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => event.id, { onDelete: "cascade" }),
    // Null after Erasure.
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    status: attendanceStatus("status").notNull(),
    // Null after Erasure.
    recordedBy: text("recorded_by").references(() => user.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    // Erased Users (null) do not collide.
    unique("event_attendance_event_user_unique").on(table.eventId, table.userId),
    index("event_attendance_user_id_idx").on(table.userId)
  ]
)

export const eventRelations = defineRelations(
  {
    absenceReason,
    event,
    eventAttendance,
    eventDetail,
    eventRegistration,
    eventRegistrationAnswer,
    eventRegistrationAnswerChoice,
    eventRegistrationQuestion,
    eventRegistrationQuestionOption,
    eventResponse,
    eventSeries,
    eventTarget,
    gig,
    group,
    location,
    rehearsal,
    socialEvent,
    user
  },
  (r) => ({
    location: {
      events: r.many.event({ from: [r.location.id], to: [r.event.locationId] })
    },
    eventSeries: {
      events: r.many.event({ from: [r.eventSeries.id], to: [r.event.seriesId] })
    },
    event: {
      location: r.one.location({ from: [r.event.locationId], to: [r.location.id] }),
      series: r.one.eventSeries({ from: [r.event.seriesId], to: [r.eventSeries.id] }),
      organiserGroup: r.one.group({ from: [r.event.organiserGroupId], to: [r.group.id] }),
      creator: r.one.user({ from: [r.event.createdBy], to: [r.user.id], alias: "eventCreator" }),
      rehearsal: r.one.rehearsal({ from: [r.event.id], to: [r.rehearsal.eventId] }),
      gig: r.one.gig({ from: [r.event.id], to: [r.gig.eventId] }),
      socialEvent: r.one.socialEvent({ from: [r.event.id], to: [r.socialEvent.eventId] }),
      details: r.many.eventDetail({ from: [r.event.id], to: [r.eventDetail.eventId] }),
      targets: r.many.eventTarget({ from: [r.event.id], to: [r.eventTarget.eventId] }),
      responses: r.many.eventResponse({ from: [r.event.id], to: [r.eventResponse.eventId] }),
      registrationQuestions: r.many.eventRegistrationQuestion({
        from: [r.event.id],
        to: [r.eventRegistrationQuestion.eventId]
      }),
      registrations: r.many.eventRegistration({ from: [r.event.id], to: [r.eventRegistration.eventId] }),
      attendance: r.many.eventAttendance({ from: [r.event.id], to: [r.eventAttendance.eventId] })
    },
    eventDetail: {
      event: r.one.event({ from: [r.eventDetail.eventId], to: [r.event.id] })
    },
    rehearsal: {
      event: r.one.event({ from: [r.rehearsal.eventId], to: [r.event.id] }),
      leader: r.one.user({ from: [r.rehearsal.leaderUserId], to: [r.user.id], alias: "rehearsalLeader" })
    },
    gig: {
      event: r.one.event({ from: [r.gig.eventId], to: [r.event.id] }),
      responsible: r.one.user({ from: [r.gig.responsibleUserId], to: [r.user.id], alias: "gigResponsible" })
    },
    socialEvent: {
      event: r.one.event({ from: [r.socialEvent.eventId], to: [r.event.id] })
    },
    eventTarget: {
      event: r.one.event({ from: [r.eventTarget.eventId], to: [r.event.id] }),
      group: r.one.group({ from: [r.eventTarget.groupId], to: [r.group.id] })
    },
    absenceReason: {
      responses: r.many.eventResponse({ from: [r.absenceReason.id], to: [r.eventResponse.absenceReasonId] })
    },
    eventResponse: {
      event: r.one.event({ from: [r.eventResponse.eventId], to: [r.event.id] }),
      user: r.one.user({ from: [r.eventResponse.userId], to: [r.user.id], alias: "eventResponse" }),
      absenceReason: r.one.absenceReason({ from: [r.eventResponse.absenceReasonId], to: [r.absenceReason.id] })
    },
    eventRegistrationQuestion: {
      event: r.one.event({ from: [r.eventRegistrationQuestion.eventId], to: [r.event.id] }),
      options: r.many.eventRegistrationQuestionOption({
        from: [r.eventRegistrationQuestion.id],
        to: [r.eventRegistrationQuestionOption.questionId]
      }),
      answers: r.many.eventRegistrationAnswer({
        from: [r.eventRegistrationQuestion.id],
        to: [r.eventRegistrationAnswer.questionId]
      })
    },
    eventRegistrationQuestionOption: {
      question: r.one.eventRegistrationQuestion({
        from: [r.eventRegistrationQuestionOption.questionId],
        to: [r.eventRegistrationQuestion.id]
      })
    },
    eventRegistration: {
      event: r.one.event({ from: [r.eventRegistration.eventId], to: [r.event.id] }),
      user: r.one.user({ from: [r.eventRegistration.userId], to: [r.user.id], alias: "eventRegistration" }),
      answers: r.many.eventRegistrationAnswer({
        from: [r.eventRegistration.id],
        to: [r.eventRegistrationAnswer.registrationId]
      })
    },
    eventRegistrationAnswer: {
      registration: r.one.eventRegistration({
        from: [r.eventRegistrationAnswer.registrationId],
        to: [r.eventRegistration.id]
      }),
      question: r.one.eventRegistrationQuestion({
        from: [r.eventRegistrationAnswer.questionId],
        to: [r.eventRegistrationQuestion.id]
      }),
      choices: r.many.eventRegistrationAnswerChoice({
        from: [r.eventRegistrationAnswer.registrationId, r.eventRegistrationAnswer.questionId],
        to: [r.eventRegistrationAnswerChoice.registrationId, r.eventRegistrationAnswerChoice.questionId]
      })
    },
    eventRegistrationAnswerChoice: {
      answer: r.one.eventRegistrationAnswer({
        from: [r.eventRegistrationAnswerChoice.registrationId, r.eventRegistrationAnswerChoice.questionId],
        to: [r.eventRegistrationAnswer.registrationId, r.eventRegistrationAnswer.questionId]
      }),
      option: r.one.eventRegistrationQuestionOption({
        from: [r.eventRegistrationAnswerChoice.optionId],
        to: [r.eventRegistrationQuestionOption.id]
      })
    },
    eventAttendance: {
      event: r.one.event({ from: [r.eventAttendance.eventId], to: [r.event.id] }),
      user: r.one.user({ from: [r.eventAttendance.userId], to: [r.user.id], alias: "eventAttendee" }),
      recorder: r.one.user({ from: [r.eventAttendance.recordedBy], to: [r.user.id], alias: "eventAttendanceRecorder" })
    }
  })
)
