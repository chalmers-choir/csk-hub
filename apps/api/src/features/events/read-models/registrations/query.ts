import { asc, eq } from "drizzle-orm"
import { AuthorizationDeniedError } from "@/core/authz"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventRegistration } from "@/core/db/schema/events"
import { type EventsAccess, withEventPermission } from "../../access"
import { answersByRegistration } from "../../registrations/answers"
import { listRegistrationQuestions } from "../../registrations/questions"
import { listWaitlist, registrationOpen } from "../../registrations/queue"

export type EventRegistrationsView = NonNullable<Awaited<ReturnType<typeof getEventRegistrations>>>

/**
 * The roster for an Event's managers: who holds a place, who waits and who withdrew, with their
 * answers. A Cancelled Event keeps its roster. Null when there is no such Event or the caller may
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
        audienceMembership: event.audienceMembership,
        visibility: event.visibility,
        audienceAll: event.audienceAll,
        includeFormer: event.includeFormer,
        capacity: event.registrationCapacity
      })
      .from(event)
      .where(eq(event.id, eventId))
    if (!row) return null

    const questions = await listRegistrationQuestions(db, eventId)
    const waitlist = await listWaitlist(db, row, now)
    const positions = new Map(waitlist.map(({ id }, index) => [id, index + 1]))
    const registrations = (await listRegistrations(db, eventId)).map((registration) => ({
      ...registration,
      queuePosition: positions.get(registration.id) ?? null,
      withdrawnAfterDeadline:
        row.respondBy !== null && registration.withdrawnAt !== null && registration.withdrawnAt > row.respondBy
    }))

    const confirmed = registrations.filter(({ status }) => status === "Registered")
    // Erasure frees the place, though the record stays among the confirmed.
    const placesTaken = confirmed.filter(({ userId }) => userId !== null).length
    const hasFreePlace = row.capacity === null || placesTaken < row.capacity
    const acceptsChanges = row.status === "Published" && now < row.startsAt
    return {
      title: row.title,
      capacity: row.capacity,
      respondBy: row.respondBy,
      signUpsOpen: registrationOpen(row, now),
      canRemove: acceptsChanges,
      canPromote: acceptsChanges && hasFreePlace && waitlist.length > 0,
      questions,
      confirmed,
      waitlisted: registrations.filter(({ status, userId }) => status === "Waitlisted" && userId !== null),
      withdrawn: registrations
        .filter(({ status }) => status === "Withdrawn")
        .sort((a, b) => (a.withdrawnAt?.getTime() ?? 0) - (b.withdrawnAt?.getTime() ?? 0))
    }
  }).catch((error: unknown) => {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  })
}

/** In sign-up order, whatever their status. */
async function listRegistrations(database: Database, eventId: string) {
  const rows = await database
    .select({
      id: eventRegistration.id,
      userId: eventRegistration.userId,
      // Null after Erasure.
      name: user.name,
      status: eventRegistration.status,
      registeredAt: eventRegistration.registeredAt,
      withdrawnAt: eventRegistration.withdrawnAt
    })
    .from(eventRegistration)
    .leftJoin(user, eq(user.id, eventRegistration.userId))
    .where(eq(eventRegistration.eventId, eventId))
    .orderBy(asc(eventRegistration.registeredAt), asc(eventRegistration.id))
  const answers = await answersByRegistration(
    database,
    rows.map(({ id }) => id)
  )
  return rows.map((row) => ({ ...row, answers: answers.get(row.id) ?? [] }))
}
