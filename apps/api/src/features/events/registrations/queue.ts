import {
  collectsRegistrations,
  type EventStatus,
  type ParticipationMode,
  registrationClosesAt
} from "@csk-hub/shared/features/events/model"
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { event, eventRegistration } from "@/core/db/schema/events"
import { RuleViolation } from "../operation"
import { listActiveEligible } from "../responses"
import { queuePromotionNotice } from "./promotion-notice"

export type RegistrationEvent = {
  id: string
  title: string
  status: EventStatus
  participationMode: ParticipationMode
  startsAt: Date
  respondBy: Date | null
  audienceAll: boolean
  audienceMembership?: typeof event.$inferSelect.audienceMembership
  visibility?: typeof event.$inferSelect.visibility
  includeFormer: boolean
  registrationCapacity: number | null
}

export type QueuedRegistration = { id: string; userId: string }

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
      audienceMembership: event.audienceMembership,
      visibility: event.visibility,
      audienceAll: event.audienceAll,
      includeFormer: event.includeFormer,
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
  return row.status === "Published" && now < registrationClosesAt(row)
}

/** An erased User's Registration keeps its row but no longer holds a place. */
export function countConfirmed(database: Database, eventId: string) {
  return database.$count(
    eventRegistration,
    and(
      eq(eventRegistration.eventId, eventId),
      eq(eventRegistration.status, "Registered"),
      isNotNull(eventRegistration.userId)
    )
  )
}

/** Who competes for a free place, first in line first. Whoever can no longer see the Event keeps a record but is skipped. */
export async function listWaitlist(
  database: Database,
  row: Pick<
    RegistrationEvent,
    "id" | "startsAt" | "audienceMembership" | "visibility" | "audienceAll" | "includeFormer"
  >,
  now: Date
): Promise<QueuedRegistration[]> {
  const waiting = await database
    .select({ id: eventRegistration.id, userId: eventRegistration.userId })
    .from(eventRegistration)
    .where(and(eq(eventRegistration.eventId, row.id), eq(eventRegistration.status, "Waitlisted")))
    .orderBy(asc(eventRegistration.registeredAt), asc(eventRegistration.id))
  if (waiting.length === 0) return []

  const eligible = new Set((await listActiveEligible(database, row, now)).map(({ id }) => id))
  return waiting.flatMap(({ id, userId }) => (userId !== null && eligible.has(userId) ? [{ id, userId }] : []))
}

/** Gives the free places to the first in line, and returns who got one. The caller notifies them. */
export async function fillPlaces(tx: Transaction, row: RegistrationEvent, now: Date) {
  const room = await countFreePlaces(tx, row)
  if (room <= 0) return []
  const promoted = (await listWaitlist(tx, row, now)).slice(0, room)
  await confirmPlaces(tx, promoted)
  return promoted
}

/** After a change that may free places: fills them while Registration is open, and notifies who got one. */
export async function fillFreedPlaces(tx: Transaction, row: RegistrationEvent, now: Date) {
  if (!collectsRegistrations(row.participationMode) || !registrationOpen(row, now)) return
  await queuePromotionNotice(tx, row, await fillPlaces(tx, row, now))
}

/**
 * Confirms one waiting Registration, which must be the first in line with a place free. Confirming
 * one that already holds a place changes nothing and returns false.
 */
export async function promoteFirstInLine(
  tx: Transaction,
  row: RegistrationEvent,
  { registrationId, now }: { registrationId: string; now: Date }
) {
  const [registration] = await tx
    .select({ status: eventRegistration.status })
    .from(eventRegistration)
    .where(and(eq(eventRegistration.id, registrationId), eq(eventRegistration.eventId, row.id)))
  if (!registration || registration.status === "Withdrawn") throw new RuleViolation("not-registered")
  if (registration.status === "Registered") return false

  const [first] = await listWaitlist(tx, row, now)
  if (first?.id !== registrationId) throw new RuleViolation("not-next-in-queue")
  if ((await countFreePlaces(tx, row)) <= 0) throw new RuleViolation("no-place-available")
  await confirmPlaces(tx, [first])
  await queuePromotionNotice(tx, row, [first])
  return true
}

async function countFreePlaces(tx: Transaction, row: RegistrationEvent) {
  if (row.registrationCapacity === null) return Number.POSITIVE_INFINITY
  return row.registrationCapacity - (await countConfirmed(tx, row.id))
}

async function confirmPlaces(tx: Transaction, registrations: QueuedRegistration[]) {
  if (registrations.length === 0) return
  const ids = registrations.map(({ id }) => id)
  await tx.update(eventRegistration).set({ status: "Registered" }).where(inArray(eventRegistration.id, ids))
}
