import { stockholmDate } from "@csk-hub/shared/core/dates"
import { collectsRegistrations, type RegistrationStatus } from "@csk-hub/shared/features/events/model"
import { and, eq, ne, type SQL } from "drizzle-orm"
import { isOpenTo } from "@/core/authz/event-audience"
import type { Database, Transaction } from "@/core/db"
import { event, eventRegistration } from "@/core/db/schema/events"
import { getAudienceMember, lockGroupAuthorizationFacts } from "@/features/org-structure"
import type { EventAuthorizer, EventsAccess } from "../access"
import { RuleViolation, runEventCommand } from "../operation"
import { eventRefreshRecipients, queueEventRefresh } from "../refresh"
import { audienceTargets } from "../responses"
import { type RegistrationAnswerInput, requireValidAnswers, replaceAnswers } from "./answers"
import { holdsPlace } from "./places"
import { queuePromotionNotice, queueRemovalNotice } from "./notices"
import { listRegistrationQuestions } from "./questions"
import {
  fillFreedPlaces,
  fillPlaces,
  lockRegistrationEvent,
  promoteFirstInLine,
  type RegistrationEvent,
  registrationOpen
} from "./queue"

/**
 * Signs the User up, or saves the answers of the Registration they already have. Someone new, or
 * back after withdrawing, joins the back of the queue and gets a place at once when one is free and
 * nobody waits ahead. Required questions must be answered even to wait.
 */
export function saveRegistration(
  { database, authorize }: EventsAccess,
  { eventId, answers, now = new Date() }: { eventId: string; answers: RegistrationAnswerInput[]; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const userId = await lockActiveUser(tx, authorize)
    const row = await lockRegistrationEvent(tx, eventId)
    await requireOpenTo(tx, row, { userId, now })
    requireRegistrationEvent(row, now)
    if (!registrationOpen(row, now)) throw new RuleViolation("registration-deadline-passed")

    const validAnswers = requireValidAnswers(await listRegistrationQuestions(tx, eventId), answers)
    const registration = await joinQueue(tx, { eventId, userId, now })
    await replaceAnswers(tx, registration.id, validAnswers)

    const promoted = await fillPlaces(tx, row, now)
    await queuePromotionNotice(
      tx,
      row,
      promoted.filter(({ id }) => id !== registration.id)
    )
    await refreshReaders(tx, eventId)
    const gotPlace = promoted.some(({ id }) => id === registration.id)
    const status: RegistrationStatus = gotPlace ? "Registered" : registration.status
    return { status }
  })
}

/**
 * Gives up the User's place or leaves the waitlist, until the Event starts. The row and its answers
 * stay. Until the deadline the freed place goes to the first in line.
 */
export function withdrawRegistration(
  { database, authorize }: EventsAccess,
  { eventId, now = new Date() }: { eventId: string; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const userId = await lockActiveUser(tx, authorize)
    const row = await lockRegistrationEvent(tx, eventId)
    requireRegistrationEvent(row, now)
    await withdraw(tx, ownRegistration(eventId, userId), now)
    await fillFreedPlaces(tx, row, now)
    await refreshReaders(tx, eventId)
  })
}

/** Takes someone off the Event for a manager, as if they had withdrawn, and tells them. They may sign up again. */
export function removeRegistration(
  database: Database,
  { eventId, registrationId, now = new Date() }: { eventId: string; registrationId: string; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const row = await lockRegistrationEvent(tx, eventId)
    requireRegistrationEvent(row, now)
    const registration = and(eq(eventRegistration.id, registrationId), eq(eventRegistration.eventId, eventId))
    const { userId } = await withdraw(tx, registration, now)
    if (userId) await queueRemovalNotice(tx, row, userId)
    await fillFreedPlaces(tx, row, now)
    await refreshReaders(tx, eventId)
  })
}

async function withdraw(tx: Transaction, registration: SQL | undefined, now: Date) {
  const [withdrawn] = await tx
    .update(eventRegistration)
    .set({ status: "Withdrawn", withdrawnAt: now })
    .where(and(registration, ne(eventRegistration.status, "Withdrawn")))
    .returning({ userId: eventRegistration.userId })
  if (!withdrawn) throw new RuleViolation("not-registered")
  return withdrawn
}

/** Gives a free place to the first in line, for a manager after the deadline. A retry notifies no one again. */
export function promoteRegistration(
  database: Database,
  { eventId, registrationId, now = new Date() }: { eventId: string; registrationId: string; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const row = await lockRegistrationEvent(tx, eventId)
    requireRegistrationEvent(row, now)
    if (await promoteFirstInLine(tx, row, { registrationId, now })) await refreshReaders(tx, eventId)
  })
}

/** Locks the User's standing and Memberships before the Event, and checks the account again under the lock. */
async function lockActiveUser(tx: Transaction, authorize: EventAuthorizer) {
  const { userId } = (await authorize(tx)).requirePermission({ action: "app.access" })
  await lockGroupAuthorizationFacts(tx, { userId, groupIds: [] })
  const access = await authorize(tx)
  return access.requirePermission({ action: "app.access" }).userId
}

async function requireOpenTo(tx: Transaction, row: RegistrationEvent, { userId, now }: { userId: string; now: Date }) {
  const targets = await audienceTargets(tx, row.id)
  const member = await getAudienceMember(tx, { userId, from: stockholmDate(row.startsAt) })
  const isOpen = isOpenTo(member, { ...row, targets }, now) || (await holdsPlace(tx, { eventId: row.id, userId }))
  if (!isOpen) throw new RuleViolation("not-in-audience")
}

/** Registrations change only on a Published Event in Registration mode, and never after it starts. */
function requireRegistrationEvent(row: RegistrationEvent, now: Date) {
  if (row.status !== "Published" || !collectsRegistrations(row.participationMode)) {
    throw new RuleViolation("registrations-closed")
  }
  if (now >= row.startsAt) throw new RuleViolation("event-started")
}

/** Keeps an active Registration as it is; anyone else starts waiting at the back of the queue. */
async function joinQueue(tx: Transaction, { eventId, userId, now }: { eventId: string; userId: string; now: Date }) {
  const [active] = await tx
    .select({ id: eventRegistration.id, status: eventRegistration.status })
    .from(eventRegistration)
    .where(and(ownRegistration(eventId, userId), ne(eventRegistration.status, "Withdrawn")))
  if (active) return active

  const waiting = { status: "Waitlisted", registeredAt: now, withdrawnAt: null } as const
  const [joined] = await tx
    .insert(eventRegistration)
    .values({ eventId, userId, ...waiting })
    .onConflictDoUpdate({ target: [eventRegistration.eventId, eventRegistration.userId], set: waiting })
    .returning({ id: eventRegistration.id, status: eventRegistration.status })
  if (!joined) throw new Error("Signing up did not return a record.")
  return joined
}

function ownRegistration(eventId: string, userId: string) {
  return and(eq(eventRegistration.eventId, eventId), eq(eventRegistration.userId, userId))
}

async function refreshReaders(tx: Transaction, eventId: string) {
  await queueEventRefresh(tx, await eventRefreshRecipients(tx, eq(event.id, eventId)))
}
