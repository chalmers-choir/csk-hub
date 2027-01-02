import { type EventStatus, statusChangesFrom } from "@csk-hub/shared/features/events/model"
import { eq } from "drizzle-orm"
import type { ManagedStorage } from "@/core/storage"
import { syncContentPhotos } from "@/core/storage/content-photos"
import type { Database } from "@/core/db"
import { event, eventAttendance, eventRegistration, eventResponse } from "@/core/db/schema/events"
import { RuleViolation, runEventCommand } from "./operation"
import { eventRefreshRecipients, queueEventRefresh, queueEventMentions } from "./refresh"
import { fillFreedPlaces, lockRegistrationEvent } from "./registrations/queue"

/**
 * Cancelling keeps the Event and everything recorded for it, and closes its Registration. A
 * reinstated Event gives any places freed meanwhile to its queue.
 */
export function changeEventStatus(
  database: Database,
  { eventId, status, actorId }: { eventId: string; status: EventStatus; actorId?: string }
) {
  return runEventCommand(database, async (tx) => {
    const [row] = await tx
      .select({ status: event.status, title: event.title, description: event.description })
      .from(event)
      .where(eq(event.id, eventId))
      .for("update")
    if (!row) throw new RuleViolation("event-not-found")
    if (!statusChangesFrom(row.status).includes(status)) throw new RuleViolation("status-change-not-allowed")
    const selection = eq(event.id, eventId)
    await tx.update(event).set({ status }).where(selection)
    if (status === "Published") await fillFreedPlaces(tx, await lockRegistrationEvent(tx, eventId), new Date())
    const readers = await eventRefreshRecipients(tx, selection)
    const isFirstPublication = row.status === "Draft" && status === "Published"
    if (isFirstPublication && actorId) await queueEventMentions(tx, { id: eventId, ...row }, { actorId, readers })
    await queueEventRefresh(tx, readers, eventId)
  })
}

/**
 * Deletes an Event in any status, with everything recorded for it: Responses, Registrations and
 * Attendance included. The database never refuses, so a caller warns first with
 * `getEventDeletionImpact`.
 */
export function deleteEvent(database: Database, eventId: string, storage?: ManagedStorage) {
  return runEventCommand(database, async (tx) => {
    const selection = eq(event.id, eventId)
    const [locked] = await tx.select({ id: event.id }).from(event).where(selection).for("update")
    if (!locked) throw new RuleViolation("event-not-found")
    const recipients = await eventRefreshRecipients(tx, selection)
    await syncContentPhotos(tx, storage, { eventId }, null, null)
    await tx.delete(event).where(selection)
    await queueEventRefresh(tx, recipients, eventId)
  })
}

export type EventDeletionImpact = { responses: number; registrations: number; attendance: number }

export async function getEventDeletionImpact(database: Database, eventId: string): Promise<EventDeletionImpact | null> {
  // One statement, since a transaction runs its queries one at a time.
  const counted = (table: typeof eventResponse | typeof eventRegistration | typeof eventAttendance) =>
    database.$count(table, eq(table.eventId, event.id))
  const [row] = await database
    .select({
      responses: counted(eventResponse),
      registrations: counted(eventRegistration),
      attendance: counted(eventAttendance)
    })
    .from(event)
    .where(eq(event.id, eventId))
  return row ?? null
}
