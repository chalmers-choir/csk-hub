import type { EventStatus, EventType } from "@csk-hub/shared/features/events/model"
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import { listGroupLabelParts } from "@/features/org-structure"
import { type EventsAccess, getEventManagementScope, managedThroughSchedule, ownEvents } from "../../access"

export type EventListFilters = {
  /** Upcoming includes ongoing Events. */
  when: "upcoming" | "past"
  status?: EventStatus
  type?: EventType
  /** Responsible adds the Choir rehearsals the actor schedules and, for an Admin, everything but others' Drafts. */
  scope?: "mine" | "responsible" | "all"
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
    const { access, actor, facts } = await getEventManagementScope(db, authorize)
    if (scope === "all") access.requirePermission({ action: "event.administer" })
    const mine = ownEvents(actor, facts)
    const responsible = or(
      mine,
      managedThroughSchedule(db, access, facts),
      actor.isAdmin ? ne(event.status, "Draft") : undefined
    )
    const visible = { mine, responsible, all: undefined }[scope]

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
        organiserGroupId: event.organiserGroupId,
        organiserName: user.name,
        audienceAll: event.audienceAll
      })
      .from(event)
      .leftJoin(user, and(isNull(event.organiserGroupId), eq(user.id, event.createdBy)))
      .where(
        and(
          visible,
          upcoming ? gt(event.endsAt, now) : lte(event.endsAt, now),
          filters.status ? eq(event.status, filters.status) : undefined,
          filters.type ? eq(event.type, filters.type) : undefined
        )
      )
      .orderBy(upcoming ? asc(event.startsAt) : desc(event.startsAt), asc(event.title))
      .for("share", { of: event })

    const targets =
      rows.length === 0
        ? []
        : await db
            .select({
              eventId: eventTarget.eventId,
              ...eventTargetColumns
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
        .map(({ eventId: _eventId, groupId, ...target }) => ({
          ...target,
          group: labelOf(groupId)
        }))
    }))
  })
}
