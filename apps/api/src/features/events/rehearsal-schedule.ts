import { type IsoDate, stockholmDate } from "@csk-hub/shared/core/dates"
import { type EventResult, type Weekday, weeklyDates } from "@csk-hub/shared/features/events/model"
import { documentMentions } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { and, eq, inArray } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import type { EventsAccess } from "./access"
import { withRehearsalSchedulePermission } from "./access"
import { runEventCommand } from "./operation"
import { takenRehearsalDates } from "./read-models/schedule/query"
import { eventRefreshRecipients, queueEventMentions, queueEventRefresh } from "./refresh"
import { createRehearsalSeries, type RehearsalSeriesInput } from "./rehearsal-series"

export type PreviewDate = { date: IsoDate; taken: boolean }

/**
 * The dates a Series on `weekday` would get, each flagged when the Choir already rehearses that
 * day, so the generator can leave it unticked. Runs in the `event.scheduleRehearsals` scope.
 */
export function previewRehearsalSeries(
  access: EventsAccess,
  {
    now = new Date(),
    ...input
  }: { choirGroupId: string; weekday: Weekday; firstDay: string; lastDay: string; now?: Date }
): Promise<EventResult<PreviewDate[]>> {
  return withRehearsalSchedulePermission(access, "all", async (database) => {
    const dates = weeklyDates(input.weekday, input.firstDay, input.lastDay, stockholmDate(now))
    if (!dates.success) return dates
    const taken = await takenRehearsalDates(database, input.choirGroupId, dates.data)
    return { success: true, data: dates.data.map((date) => ({ date, taken: taken.has(date) })) }
  })
}

/** One Series of Draft Rehearsals for a whole Choir, created by the scope's actor. */
export function createScheduledSeries(access: EventsAccess, input: Omit<RehearsalSeriesInput, "createdBy">) {
  return withRehearsalSchedulePermission(access, "all", (database, scope) =>
    createRehearsalSeries(database, { ...input, createdBy: scope.actorId })
  )
}

/**
 * Publishes the listed Drafts, all or nothing. Each is locked and checked against
 * `event.changeStatus` in the schedule scope, so only Events the scheduler manages can be
 * published here; any that is no longer a Draft is left as it is. Returns how many were published.
 */
export function publishRehearsalDrafts(access: EventsAccess, eventIds: readonly string[]) {
  return withRehearsalSchedulePermission(access, "all", (database, schedule) =>
    runEventCommand(database, async (tx) => {
      const drafts = await tx
        .select({
          id: event.id,
          title: event.title,
          description: event.description,
          organiserGroupId: event.organiserGroupId,
          createdBy: event.createdBy,
          type: event.type
        })
        .from(event)
        .where(and(inArray(event.id, [...eventIds]), eq(event.status, "Draft")))
        .orderBy(event.id)
        .for("update")
      if (drafts.length === 0) return 0
      const draftIds = drafts.map(({ id }) => id)
      const selection = inArray(event.id, draftIds)
      const targets = await tx
        .select({
          eventId: eventTarget.eventId,
          ...eventTargetColumns
        })
        .from(eventTarget)
        .where(inArray(eventTarget.eventId, draftIds))
      for (const draft of drafts) {
        const context = schedule.eventContext({
          ...draft,
          targets: targets.filter(({ eventId }) => eventId === draft.id)
        })
        schedule.access.requirePermission({ action: "event.changeStatus", context })
      }
      await tx.update(event).set({ status: "Published" }).where(selection)
      await queueScheduleMentions(tx, drafts, schedule.actorId)
      await queueEventRefresh(tx, await eventRefreshRecipients(tx, selection))
      return drafts.length
    })
  )
}

/** Someone mentioned in several of the Rehearsals published together hears about one of them. */
async function queueScheduleMentions(
  tx: Transaction,
  rehearsals: { id: string; title: string; description: RichTextDocument | null }[],
  actorId: string
) {
  const notified = new Set<string>()
  for (const rehearsal of rehearsals) {
    if (documentMentions(rehearsal.description).size === 0) continue
    const readers = await eventRefreshRecipients(tx, eq(event.id, rehearsal.id))
    const unaware = readers.filter((id) => !notified.has(id))
    for (const id of await queueEventMentions(tx, rehearsal, { actorId, readers: unaware })) notified.add(id)
  }
}
