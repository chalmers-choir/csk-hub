import { eq } from "drizzle-orm"
import { AuthorizationDeniedError } from "@/core/authz"
import { event } from "@/core/db/schema/events"
import { type EventsAccess, withEventPermission } from "../../access"
import { listRegistrationQuestions } from "../../registration-form"
import { eligibleRegistrationQueue, listRegistrations, registrationOpen } from "../../registrations"

export type EventRegistrationsView = NonNullable<Awaited<ReturnType<typeof getEventRegistrations>>>

/**
 * The roster for an Event's managers: confirmed, waitlisted and withdrawn Registrations, each with
 * its answers, a cancelled Event's included. Null when there is no such Event or the caller may
 * not manage it.
 */
export async function getEventRegistrations(
  access: EventsAccess,
  { eventId, now = new Date() }: { eventId: string; now?: Date }
) {
  return withEventPermission(access, { action: "event.manage", eventId }, async (db) => {
    const [row] = await db
      .select({
        id: event.id,
        title: event.title,
        status: event.status,
        startsAt: event.startsAt,
        respondBy: event.respondBy,
        capacity: event.registrationCapacity
      })
      .from(event)
      .where(eq(event.id, eventId))
    if (!row) return null
    const questions = await listRegistrationQuestions(db, eventId)
    const waiting = await eligibleRegistrationQueue(db, row, now)
    const positions = new Map(waiting.map(({ id }, index) => [id, index + 1]))
    const registrations = (await listRegistrations(db, eventId)).map((registration) => ({
      ...registration,
      queuePosition: positions.get(registration.id) ?? null
    }))
    const confirmed = registrations.filter(({ status }) => status === "Registered")
    // An erased User's Registration waits for nothing; it stays only in the confirmed or withdrawn record.
    const waitlisted = registrations.filter(({ status, userId }) => status === "Waitlisted" && userId !== null)
    const withdrawn = registrations
      .filter(({ status }) => status === "Withdrawn")
      .sort((a, b) => (a.withdrawnAt?.getTime() ?? 0) - (b.withdrawnAt?.getTime() ?? 0))
    const room = row.capacity === null || confirmed.filter(({ userId }) => userId !== null).length < row.capacity
    return {
      title: row.title,
      capacity: row.capacity,
      respondBy: row.respondBy,
      signUpsOpen: registrationOpen(row, now),
      // After the deadline the next in line waits for a manager; before it, places fill by themselves.
      canPromote: row.status === "Published" && now < row.startsAt && room && waiting.length > 0,
      questions,
      confirmed,
      waitlisted,
      withdrawn
    }
  }).catch((error: unknown) => {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  })
}
