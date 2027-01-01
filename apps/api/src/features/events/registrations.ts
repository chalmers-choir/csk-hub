import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { defaultLocale } from "@csk-hub/shared/core/i18n/locales"
import { eventPath } from "@csk-hub/shared/core/navigation/site"
import { LONG_TEXT_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import {
  collectsRegistrations,
  type EventStatus,
  type ParticipationMode,
  type RegistrationStatus,
  registrationClosesAt
} from "@csk-hub/shared/features/events/model"
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventRegistration,
  eventRegistrationAnswer,
  eventRegistrationAnswerChoice,
  eventRegistrationQuestion,
  eventRegistrationQuestionOption
} from "@/core/db/schema/events"
import { getUserPreferences } from "@/core/preferences"
import { queueActivity } from "@/core/realtime/outbox"
import { listMembershipsOfUser, lockGroupAuthorizationFacts } from "@/features/org-structure"
import { inAudience } from "@/core/authz/event-audience"
import { stockholmDate } from "@csk-hub/shared/core/dates"
import type { EventsAccess } from "./access"
import { eventRefreshRecipients, queueEventRefresh } from "./refresh"
import { RuleViolation, runEventCommand } from "./operation"
import { listRegistrationQuestions, type RegistrationQuestion } from "./registration-form"
import { audienceTargets, listActiveAudience } from "./responses"

/** One question's answer: text for Text, `checked` for Checkbox, the chosen options for the choice kinds. */
export type RegistrationAnswerInput = {
  questionId: string
  text?: string | null
  checked?: boolean | null
  optionIds?: string[] | null
}

type RegistrationEvent = {
  id: string
  title: string
  status: EventStatus
  participationMode: ParticipationMode
  startsAt: Date
  respondBy: Date | null
  registrationCapacity: number | null
}

/**
 * Sign-ups, withdrawals, promotions and capacity changes for one Event lock its row first, so the
 * headcount a command checks cannot change before it writes.
 */
export async function lockRegistrationEvent(tx: Transaction, eventId: string): Promise<RegistrationEvent> {
  const [row] = await tx
    .select({
      id: event.id,
      title: event.title,
      status: event.status,
      participationMode: event.participationMode,
      startsAt: event.startsAt,
      respondBy: event.respondBy,
      registrationCapacity: event.registrationCapacity
    })
    .from(event)
    .where(eq(event.id, eventId))
    .for("update")
  if (!row) throw new RuleViolation("event-not-found")
  return row
}

/** Sign-ups, answer edits and automatic promotions run until the deadline, or the start without one. */
export function registrationOpen(row: Pick<RegistrationEvent, "status" | "startsAt" | "respondBy">, now: Date) {
  return row.status === "Published" && now < registrationClosesAt(row) && now < row.startsAt
}

/**
 * Signs the User up, or saves their answers when they already hold a place or wait for one. A new
 * sign-up, or a rejoin after withdrawing, joins the back of the queue and is confirmed at once
 * when no one is ahead and there is room. Answers to every required question are needed even to
 * wait.
 */
export function saveRegistration(
  { database, authorize }: EventsAccess,
  { eventId, answers, now = new Date() }: { eventId: string; answers: RegistrationAnswerInput[]; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const { userId } = (await authorize(tx)).requirePermission({ action: "app.access" })
    await lockGroupAuthorizationFacts(tx, { userId, groupIds: [] })
    const access = await authorize(tx)
    access.requirePermission({ action: "app.access" })
    const row = await lockRegistrationEvent(tx, eventId)
    const targets = await audienceTargets(tx, eventId)
    const memberships = await listMembershipsOfUser(tx, { userId, from: stockholmDate(row.startsAt) })
    if (!inAudience(memberships, { startsAt: row.startsAt, targets }, now)) throw new RuleViolation("not-in-audience")
    if (row.status !== "Published" || !collectsRegistrations(row.participationMode)) {
      throw new RuleViolation("registrations-closed")
    }
    if (now >= row.startsAt) throw new RuleViolation("event-started")
    if (!registrationOpen(row, now)) throw new RuleViolation("registration-deadline-passed")

    const questions = await listRegistrationQuestions(tx, eventId)
    const values = answerValues(questions, answers)
    const [existing] = await tx
      .select({ id: eventRegistration.id, status: eventRegistration.status })
      .from(eventRegistration)
      .where(and(eq(eventRegistration.eventId, eventId), eq(eventRegistration.userId, userId)))
    let registrationId: string
    let status: RegistrationStatus
    if (existing && existing.status !== "Withdrawn") {
      registrationId = existing.id
      status = existing.status
    } else if (existing) {
      registrationId = existing.id
      status = "Waitlisted"
      await tx
        .update(eventRegistration)
        .set({ status, withdrawnAt: null, registeredAt: now })
        .where(eq(eventRegistration.id, existing.id))
    } else {
      status = "Waitlisted"
      const [created] = await tx
        .insert(eventRegistration)
        .values({ eventId, userId, status, registeredAt: now })
        .returning({ id: eventRegistration.id })
      if (!created) throw new Error("Registration creation did not return a record.")
      registrationId = created.id
    }
    await writeAnswers(tx, registrationId, values)

    const promoted = await fillPlaces(tx, row, now)
    if (promoted.some(({ id }) => id === registrationId)) status = "Registered"
    await notifyPromoted(
      tx,
      row,
      promoted.filter(({ id }) => id !== registrationId),
      now
    )
    await queueEventRefresh(tx, await eventRefreshRecipients(tx, eq(event.id, eventId)))
    return { status }
  })
}

/**
 * Gives up the User's place or leaves the waitlist, until the Event starts. The row and its answers
 * stay. Before the deadline the freed place goes to the first in the queue.
 */
export function withdrawRegistration(
  { database, authorize }: EventsAccess,
  { eventId, now = new Date() }: { eventId: string; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const { userId } = (await authorize(tx)).requirePermission({ action: "app.access" })
    await lockGroupAuthorizationFacts(tx, { userId, groupIds: [] })
    const access = await authorize(tx)
    access.requirePermission({ action: "app.access" })
    const row = await lockRegistrationEvent(tx, eventId)
    if (row.status !== "Published" || !collectsRegistrations(row.participationMode)) {
      throw new RuleViolation("registrations-closed")
    }
    if (now >= row.startsAt) throw new RuleViolation("event-started")
    const [withdrawn] = await tx
      .update(eventRegistration)
      .set({
        status: "Withdrawn",
        withdrawnAt: now,
        withdrawnAfterDeadline: row.respondBy !== null && now > row.respondBy
      })
      .where(
        and(
          eq(eventRegistration.eventId, eventId),
          eq(eventRegistration.userId, userId),
          inArray(eventRegistration.status, ["Registered", "Waitlisted"])
        )
      )
      .returning({ id: eventRegistration.id })
    if (!withdrawn) throw new RuleViolation("not-registered")
    await fillOpenPlaces(tx, row, now)
    await queueEventRefresh(tx, await eventRefreshRecipients(tx, eq(event.id, eventId)))
  })
}

/**
 * Confirms the first in the queue, for a manager after the deadline. It must be the next in line and
 * there must be room. Promoting someone already confirmed changes nothing, so a retry notifies no one.
 */
export function promoteRegistration(
  database: Database,
  { eventId, registrationId, now = new Date() }: { eventId: string; registrationId: string; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const row = await lockRegistrationEvent(tx, eventId)
    if (row.status !== "Published" || !collectsRegistrations(row.participationMode)) {
      throw new RuleViolation("registrations-closed")
    }
    if (now >= row.startsAt) throw new RuleViolation("event-started")
    const [registration] = await tx
      .select({ id: eventRegistration.id, userId: eventRegistration.userId, status: eventRegistration.status })
      .from(eventRegistration)
      .where(and(eq(eventRegistration.id, registrationId), eq(eventRegistration.eventId, eventId)))
    if (!registration || registration.status === "Withdrawn") throw new RuleViolation("not-registered")
    if (registration.status === "Registered") return
    const [next] = await eligibleRegistrationQueue(tx, row, now)
    if (next?.id !== registration.id) throw new RuleViolation("not-next-in-queue")
    if ((await roomFor(tx, row)) <= 0) throw new RuleViolation("no-place-available")
    await confirm(tx, [registration])
    await notifyPromoted(tx, row, [registration], now)
    await queueEventRefresh(tx, await eventRefreshRecipients(tx, eq(event.id, eventId)))
  })
}

/** After a change that may free places: confirms the queue while Registration is open. */
export async function fillOpenPlaces(tx: Transaction, row: RegistrationEvent, now: Date) {
  if (!collectsRegistrations(row.participationMode) || !registrationOpen(row, now)) return
  await notifyPromoted(tx, row, await fillPlaces(tx, row, now), now)
}

/** An erased User's Registration keeps its row but no longer holds a place or waits for one. */
export async function countConfirmed(database: Database, eventId: string) {
  return database.$count(
    eventRegistration,
    and(
      eq(eventRegistration.eventId, eventId),
      eq(eventRegistration.status, "Registered"),
      isNotNull(eventRegistration.userId)
    )
  )
}

async function roomFor(tx: Transaction, row: RegistrationEvent) {
  if (row.registrationCapacity === null) return Number.POSITIVE_INFINITY
  return row.registrationCapacity - (await countConfirmed(tx, row.id))
}

/** Only still eligible, active Audience members compete for places; older records stay intact. */
export async function eligibleRegistrationQueue(
  database: Database,
  row: Pick<RegistrationEvent, "id" | "startsAt">,
  now: Date
) {
  const waiting = await database
    .select({ id: eventRegistration.id, userId: eventRegistration.userId })
    .from(eventRegistration)
    .where(
      and(
        eq(eventRegistration.eventId, row.id),
        eq(eventRegistration.status, "Waitlisted"),
        isNotNull(eventRegistration.userId)
      )
    )
    .orderBy(asc(eventRegistration.registeredAt), asc(eventRegistration.id))
  if (waiting.length === 0) return []
  const audience = new Set((await listActiveAudience(database, row, now)).map(({ id }) => id))
  return waiting.filter(({ userId }) => userId !== null && audience.has(userId))
}

async function fillPlaces(tx: Transaction, row: RegistrationEvent, now: Date) {
  const room = await roomFor(tx, row)
  if (room <= 0) return []
  const promoted = (await eligibleRegistrationQueue(tx, row, now)).slice(0, room)
  await confirm(tx, promoted)
  return promoted
}

async function confirm(tx: Transaction, registrations: { id: string }[]) {
  if (registrations.length === 0) return
  await tx
    .update(eventRegistration)
    .set({ status: "Registered" })
    .where(
      inArray(
        eventRegistration.id,
        registrations.map(({ id }) => id)
      )
    )
}

const PROMOTION_TEXT: Record<Locale, string> = {
  en: "A place opened up and your registration is confirmed.",
  sv: "En plats har blivit ledig och din anmälan är bekräftad.",
  de: "Ein Platz ist frei geworden und deine Anmeldung ist bestätigt."
}

/**
 * Queued in the promotion's transaction, so it is sent once the promotion commits and never for one
 * that rolled back. It names the Event and links to it, never the answers.
 */
async function notifyPromoted(
  tx: Transaction,
  row: RegistrationEvent,
  promoted: { userId: string | null }[],
  now: Date
) {
  if (promoted.length === 0) return
  // Recheck before queueing a notice containing the Event title.
  const audience = new Set((await listActiveAudience(tx, row, now)).map(({ id }) => id))
  for (const { userId } of promoted) {
    if (!userId || !audience.has(userId)) continue
    const { locale } = await getUserPreferences(tx, userId)
    const body = PROMOTION_TEXT[locale ?? defaultLocale]
    await queueActivity(
      tx,
      [userId],
      { kind: "events.changed", toast: { title: { key: "registrationConfirmed" }, description: row.title } },
      { title: row.title, body, href: eventPath(row.id) }
    )
  }
}

type AnswerValue = { questionId: string; text: string | null; checked: boolean | null; optionIds: string[] }

/** Every answer fits its question's kind, and every required question is answered. */
function answerValues(questions: RegistrationQuestion[], answers: RegistrationAnswerInput[]): AnswerValue[] {
  const byQuestion = new Map(questions.map((question) => [question.id, question]))
  const given = new Map<string, AnswerValue>()
  for (const answer of answers) {
    const question = byQuestion.get(answer.questionId)
    if (!question || given.has(answer.questionId)) throw new RuleViolation("answer-invalid")
    const text = answer.text?.trim() || null
    const optionIds = [...new Set(answer.optionIds ?? [])]
    const checked = answer.checked ?? null
    if (question.kind !== "Text" && answer.text != null) throw new RuleViolation("answer-invalid")
    if (question.kind !== "Checkbox" && checked !== null) throw new RuleViolation("answer-invalid")
    if ((question.kind === "Text" || question.kind === "Checkbox") && optionIds.length > 0) {
      throw new RuleViolation("answer-invalid")
    }
    if (text && text.length > LONG_TEXT_MAX_LENGTH) throw new RuleViolation("answer-invalid")
    if (optionIds.some((id) => !question.options.some((option) => option.id === id))) {
      throw new RuleViolation("answer-invalid")
    }
    if (question.kind === "SingleChoice" && optionIds.length > 1) throw new RuleViolation("answer-invalid")
    given.set(question.id, { questionId: question.id, text, checked, optionIds })
  }
  for (const question of questions) {
    const answer = given.get(question.id)
    const answered =
      answer !== undefined &&
      (question.kind === "Text"
        ? answer.text !== null
        : question.kind === "Checkbox"
          ? answer.checked === true
          : answer.optionIds.length > 0)
    if (question.required && !answered) throw new RuleViolation("answer-required")
  }
  // An unanswered question has no row; an unticked checkbox is stored as false.
  return questions.flatMap((question) => {
    const answer = given.get(question.id)
    if (!answer) return question.kind === "Checkbox" ? [{ ...emptyAnswer(question.id), checked: false }] : []
    if (question.kind === "Text" && answer.text === null) return []
    if (question.kind === "Checkbox") return [{ ...answer, checked: answer.checked ?? false }]
    if (question.kind !== "Text" && answer.optionIds.length === 0) return []
    return [answer]
  })
}

function emptyAnswer(questionId: string): AnswerValue {
  return { questionId, text: null, checked: null, optionIds: [] }
}

async function writeAnswers(tx: Transaction, registrationId: string, values: AnswerValue[]) {
  await tx.delete(eventRegistrationAnswer).where(eq(eventRegistrationAnswer.registrationId, registrationId))
  if (values.length === 0) return
  await tx
    .insert(eventRegistrationAnswer)
    .values(values.map(({ questionId, text, checked }) => ({ registrationId, questionId, text, checked })))
  const choices = values.flatMap(({ questionId, optionIds }) =>
    optionIds.map((optionId) => ({ registrationId, questionId, optionId }))
  )
  if (choices.length) await tx.insert(eventRegistrationAnswerChoice).values(choices)
}

export type RegistrationRow = Awaited<ReturnType<typeof listRegistrations>>[number]

/**
 * Every Registration of an Event with its User's name and its answers: confirmed and waitlisted
 * ones in queue order, then withdrawn ones. The answers are private to the User and the Event's
 * managers.
 */
export async function listRegistrations(database: Database, eventId: string) {
  const rows = await database
    .select({
      id: eventRegistration.id,
      userId: eventRegistration.userId,
      // Null after Erasure.
      name: user.name,
      status: eventRegistration.status,
      registeredAt: eventRegistration.registeredAt,
      withdrawnAt: eventRegistration.withdrawnAt,
      withdrawnAfterDeadline: eventRegistration.withdrawnAfterDeadline
    })
    .from(eventRegistration)
    .leftJoin(user, eq(user.id, eventRegistration.userId))
    .where(eq(eventRegistration.eventId, eventId))
    .orderBy(asc(eventRegistration.registeredAt), asc(eventRegistration.id))
  const answers = await answersOf(
    database,
    rows.map(({ id }) => id)
  )
  return rows.map((row) => ({ ...row, answers: answers.get(row.id) ?? [] }))
}

/** One User's Registration, with their answers. */
export async function getOwnRegistration(
  database: Database,
  { eventId, userId, waiting }: { eventId: string; userId: string; waiting: readonly { id: string }[] }
) {
  const [row] = await database
    .select({
      id: eventRegistration.id,
      status: eventRegistration.status,
      registeredAt: eventRegistration.registeredAt,
      withdrawnAt: eventRegistration.withdrawnAt
    })
    .from(eventRegistration)
    .where(and(eq(eventRegistration.eventId, eventId), eq(eventRegistration.userId, userId)))
  if (!row) return null
  const answers = await answersOf(database, [row.id])
  const position = row.status === "Waitlisted" ? waiting.findIndex(({ id }) => id === row.id) : -1
  return {
    ...row,
    queuePosition: position < 0 ? null : position + 1,
    answers: answers.get(row.id) ?? []
  }
}

async function answersOf(database: Database, registrationIds: string[]) {
  const byRegistration = new Map<string, AnswerValue[]>()
  if (registrationIds.length === 0) return byRegistration
  const rows = await database
    .select({
      registrationId: eventRegistrationAnswer.registrationId,
      questionId: eventRegistrationAnswer.questionId,
      text: eventRegistrationAnswer.text,
      checked: eventRegistrationAnswer.checked,
      optionIds: sql<string[]>`coalesce(array_agg(${eventRegistrationAnswerChoice.optionId}::text
        order by ${eventRegistrationQuestionOption.sortOrder}, ${eventRegistrationQuestionOption.id})
        filter (where ${eventRegistrationAnswerChoice.optionId} is not null), '{}')`
    })
    .from(eventRegistrationAnswer)
    .innerJoin(eventRegistrationQuestion, eq(eventRegistrationQuestion.id, eventRegistrationAnswer.questionId))
    .leftJoin(
      eventRegistrationAnswerChoice,
      and(
        eq(eventRegistrationAnswerChoice.registrationId, eventRegistrationAnswer.registrationId),
        eq(eventRegistrationAnswerChoice.questionId, eventRegistrationAnswer.questionId)
      )
    )
    .leftJoin(
      eventRegistrationQuestionOption,
      eq(eventRegistrationQuestionOption.id, eventRegistrationAnswerChoice.optionId)
    )
    .where(inArray(eventRegistrationAnswer.registrationId, registrationIds))
    .groupBy(
      eventRegistrationAnswer.registrationId,
      eventRegistrationAnswer.questionId,
      eventRegistrationQuestion.sortOrder,
      eventRegistrationQuestion.id
    )
    .orderBy(asc(eventRegistrationQuestion.sortOrder), asc(eventRegistrationQuestion.id))
  for (const { registrationId, ...answer } of rows) {
    byRegistration.set(registrationId, [...(byRegistration.get(registrationId) ?? []), answer])
  }
  return byRegistration
}
