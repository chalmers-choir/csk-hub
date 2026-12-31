import type { EventStatus, EventType } from "@csk-hub/shared/features/events/model"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, desc, eq, gt, inArray, lte, or, sql } from "drizzle-orm"
import { event, eventTarget } from "@/core/db/schema/events"
import { listGroupLabelParts } from "@/features/org-structure"
import { type EventsAccess, getEventManagementScope, managedEventGroupIds } from "../../access"

export type EventListFilters = {
  /** Upcoming includes ongoing Events. */
  when: "upcoming" | "past"
  status?: EventStatus
  type?: EventType
  scope?: "mine" | "all"
}

export type EventListRow = Awaited<ReturnType<typeof listManagedEvents>>[number]

/**
 * Filtered to manageable Events before loading. Upcoming soonest first, past most recent first.
 * Groups come with the parts a client names them by, archived or not; clients order the Targets by
 * their own labels.
 */
export async function listManagedEvents(
  { database, authorize }: EventsAccess,
  { now, scope = "mine", ...filters }: EventListFilters & { now: Date }
) {
  return database.transaction(async (db) => {
    const actualGroupsOnly = scope === "mine"
    const { access, facts } = await getEventManagementScope(db, authorize, { actualGroupsOnly })
    const actor = access.requirePermission({ action: "app.access" })
    if (scope === "all") access.requirePermission({ action: "event.administer" })
    const manageableIds = managedEventGroupIds(access, facts, { actualGroupsOnly })
    const groups = manageableIds.length > 0 ? inArray(event.organiserGroupId, manageableIds) : sql`false`
    const visible = scope === "all" ? undefined : actor.isAdmin ? or(groups, eq(event.createdBy, actor.userId)) : groups

    const upcoming = filters.when === "upcoming"
    const rows = await db
      .select({
        id: event.id,
        title: event.title,
        type: event.type,
        status: event.status,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        allDay: event.allDay,
        organiserGroupId: event.organiserGroupId
      })
      .from(event)
      .where(
        and(
          visible,
          upcoming ? gt(event.endsAt, now) : lte(event.endsAt, now),
          filters.status ? eq(event.status, filters.status) : undefined,
          filters.type ? eq(event.type, filters.type) : undefined
        )
      )
      .orderBy(upcoming ? asc(event.startsAt) : desc(event.startsAt), asc(event.title))
      .for("share")

    const targets =
      rows.length === 0
        ? []
        : await db
            .select({
              eventId: eventTarget.eventId,
              groupId: eventTarget.groupId,
              voiceFamily: eventTarget.voiceFamily
            })
            .from(eventTarget)
            .where(
              inArray(
                eventTarget.eventId,
                rows.map(({ id }) => id)
              )
            )
            .orderBy(asc(eventTarget.id))

    const groupIds = [...rows.map(({ organiserGroupId }) => organiserGroupId), ...targets.map(({ groupId }) => groupId)]
    const labels = await listGroupLabelParts(db, [...new Set(groupIds.filter((id): id is string => id !== null))])
    const labelOf = (groupId: string | null) => (groupId ? (labels.get(groupId) ?? null) : null)

    return rows.map(({ organiserGroupId, ...row }) => ({
      ...row,
      organiserGroup: labelOf(organiserGroupId),
      targets: targets
        .filter(({ eventId }) => eventId === row.id)
        .map(({ groupId, voiceFamily }) => ({
          group: labelOf(groupId),
          voiceFamily: voiceFamily as VoiceFamily | null
        }))
    }))
  })
}
