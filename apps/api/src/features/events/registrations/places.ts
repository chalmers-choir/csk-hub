import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { eventRegistration } from "@/core/db/schema/events"

/** Who holds a confirmed place in which of the Events. */
export function listPlaceHolders(database: Database, eventIds: string[]) {
  return database
    .select({ eventId: eventRegistration.eventId, userId: eventRegistration.userId })
    .from(eventRegistration)
    .where(and(inArray(eventRegistration.eventId, eventIds), eq(eventRegistration.status, "Registered")))
}

/** A confirmed place keeps the Event open to its holder, so that they can still give it up. Waiting for one doesn't. */
export async function holdsPlace(database: Database, { eventId, userId }: { eventId: string; userId: string }) {
  return (await listPlaceHolders(database, [eventId])).some((holder) => holder.userId === userId)
}
