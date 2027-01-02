import { addDays, stockholmDate, stockholmLocalDateTime } from "@csk-hub/shared/core/dates"
import type { PastGroupType } from "@csk-hub/shared/core/org-structure"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { type EventStatus, type OfficialEventType, officialTypeOf } from "@csk-hub/shared/features/events/model"
import { type AnyColumn, asc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { AuthorizationDeniedError } from "@/core/authz"
import { isPastGroup } from "@/core/authz/group-policies"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventDetail,
  eventTarget,
  eventTargetColumns,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { listActiveGroups, listGroupLabelParts } from "@/features/org-structure"
import {
  addressableGroups,
  type EventsAccess,
  getEventManagementScope,
  organiserChoices,
  type TargetInput,
  targetFacts,
  withEventPermission
} from "../../access"
import { getEventDeletionImpact } from "../../lifecycle"
import { listRegistrationQuestions } from "../../registrations/questions"

type KeptOptions = {
  locationIds?: string[]
  groupIds?: string[]
  pastGroupTypes?: PastGroupType[]
  userIds?: string[]
  event?: Pick<typeof event.$inferSelect, "type" | "audienceAll" | "organiserGroupId"> & { targets: TargetInput[] }
}

export type EventFormOptions = Awaited<ReturnType<typeof getEventFormOptions>>

/**
 * What the form's pickers offer: active Locations, groups and Users, plus any archived or Deactivated
 * one the Event already uses, so editing it never silently drops a value. Groups come unsorted,
 * with the parts a client names them by: clients sort by their own label.
 */
export async function getEventFormOptions({ database, authorize }: EventsAccess, kept: KeptOptions = {}) {
  return database.transaction((tx) => loadEventFormOptions(tx, authorize, kept))
}

async function loadEventFormOptions(database: Transaction, authorize: EventsAccess["authorize"], kept: KeptOptions) {
  const { access, actor, facts } = await getEventManagementScope(database, authorize)
  const { everyday, official } = organiserChoices(access, facts)
  // The Event's own organiser stays offered, as the Board edits Choir rehearsals it cannot organise.
  const keptOrganiserId = kept.event?.organiserGroupId
  const keptType = kept.event && officialTypeOf({ ...kept.event, targets: targetFacts(facts, kept.event.targets) })
  const withOwnOrganiser = (ids: string[], officialType: OfficialEventType | null) =>
    keptOrganiserId && keptType === officialType ? [...new Set([...ids, keptOrganiserId])] : ids

  const locations = await database
    .select({ id: location.id, name: location.name, active: location.active })
    .from(location)
    .where(or(eq(location.active, true), keep(location.id, kept.locationIds)))
    .orderBy(asc(location.name))
  // Past committees are offered only to those who may address their pateter.
  const everydayOrganiserIds = withOwnOrganiser(everyday, null)
  const addressable = await addressableGroups(database, actor, facts, everydayOrganiserIds)
  const offeredPastIds = [...addressable.pastIds, ...(kept.groupIds ?? [])]
  const hiddenIds = facts.groups.filter((group) => isPastGroup(group)).map(({ id }) => id)
  const active = (await listActiveGroups(database, offeredPastIds)).filter(
    ({ id }) => !hiddenIds.includes(id) || offeredPastIds.includes(id)
  )
  const labels = await listGroupLabelParts(
    database,
    active.map(({ id }) => id)
  )
  const groups = active.flatMap((group) => {
    const label = labels.get(group.id)
    return label ? [{ id: group.id, active: group.active, label }] : []
  })
  const users = await database
    .select({
      id: user.id,
      name: user.name,
      email: access.actor?.isAdmin ? user.email : sql<string | null>`null`
    })
    .from(user)
    .where(or(isNull(user.banned), eq(user.banned, false), keep(user.id, kept.userIds)))
    .orderBy(asc(user.name))

  return {
    locations,
    organiserGroupIds: everydayOrganiserIds,
    audiencesByOrganiser: addressable.byOrganiser,
    officialOrganiserGroupIds: {
      Concert: withOwnOrganiser(official.Concert, "Concert"),
      Gig: withOwnOrganiser(official.Gig, "Gig"),
      Körmöte: withOwnOrganiser(official.Körmöte, "Körmöte"),
      Social: withOwnOrganiser(official.Social, "Social"),
      Rehearsal: withOwnOrganiser(official.Rehearsal, "Rehearsal"),
      Rephelg: withOwnOrganiser(official.Rephelg, "Rephelg")
    },
    pastGroupTypes: [...new Set([...addressable.pastTypes, ...(kept.pastGroupTypes ?? [])])],
    groups,
    users
  }
}

function keep(column: AnyColumn, ids: string[] | undefined) {
  return ids && ids.length > 0 ? inArray(column, ids) : undefined
}

export type EventEditor = NonNullable<Awaited<ReturnType<typeof getEventEditor>>>

/** Null when there is no such Event or the caller may not manage it. */
export async function getEventEditor(access: EventsAccess, eventId: string) {
  return withEventPermission(access, { action: "event.manage", eventId }, async (db) => {
    const [row] = await db
      .select({
        event,
        creatorName: user.name,
        leaderUserId: rehearsal.leaderUserId,
        responsibleUserId: gig.responsibleUserId,
        contactName: gig.contactName,
        contactDetails: gig.contactDetails,
        costInfo: socialEvent.costInfo
      })
      .from(event)
      .leftJoin(user, eq(user.id, event.createdBy))
      .leftJoin(rehearsal, eq(rehearsal.eventId, event.id))
      .leftJoin(gig, eq(gig.eventId, event.id))
      .leftJoin(socialEvent, eq(socialEvent.eventId, event.id))
      .where(eq(event.id, eventId))
    if (!row) return null

    const targets = await db
      .select({
        ...eventTargetColumns
      })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, eventId))
    const details = await db
      .select({ label: eventDetail.label, value: eventDetail.value })
      .from(eventDetail)
      .where(eq(eventDetail.eventId, eventId))
      .orderBy(asc(eventDetail.sortOrder))
    const impact = await getEventDeletionImpact(db, eventId)
    const stored = row.event
    const userIds = [row.leaderUserId, row.responsibleUserId].filter((id): id is string => Boolean(id))
    const groupIds = [stored.organiserGroupId, ...targets.map(({ groupId }) => groupId)].filter((id): id is string =>
      Boolean(id)
    )
    const options = await loadEventFormOptions(db, access.authorize, {
      locationIds: stored.locationId ? [stored.locationId] : [],
      groupIds,
      pastGroupTypes: targets.flatMap(({ pastGroupType }) => (pastGroupType ? [pastGroupType] : [])),
      userIds,
      event: { ...stored, targets }
    })

    const values: EventFormValues = {
      type: stored.type,
      title: stored.title,
      description: stored.description,
      allDay: stored.allDay,
      startsAt: stockholmLocalDateTime(stored.startsAt),
      endsAt: stockholmLocalDateTime(stored.endsAt),
      firstDay: stockholmDate(stored.startsAt),
      // An all-day Event ends at 00:00 after its last day; a timed one on the day it ends.
      lastDay: stored.allDay ? addDays(stockholmDate(stored.endsAt), -1) : stockholmDate(stored.endsAt),
      callTime: stored.callTime ? stockholmLocalDateTime(stored.callTime) : "",
      respondBy: stored.respondBy ? stockholmLocalDateTime(stored.respondBy) : "",
      participationMode: stored.participationMode,
      locationId: stored.locationId ?? "",
      locationText: stored.locationText ?? "",
      organiserGroupId: stored.organiserGroupId ?? "",
      leaderUserId: row.leaderUserId ?? "",
      responsibleUserId: row.responsibleUserId ?? "",
      contactName: row.contactName ?? "",
      contactDetails: row.contactDetails ?? "",
      costInfo: row.costInfo ?? "",
      targets: targets.map(({ groupId, voiceCapability, pastGroupType, includesSitting }) => ({
        groupId: groupId ?? "",
        voiceCapability: voiceCapability ?? "",
        pastGroupType: pastGroupType ?? "",
        includesSitting
      })),
      audienceMembership: stored.audienceMembership,
      visibility: stored.visibility,
      audienceAll: stored.audienceAll,
      details,
      registrationCapacity: stored.registrationCapacity === null ? "" : String(stored.registrationCapacity),
      questions: await listRegistrationQuestions(db, eventId)
    }

    return {
      id: stored.id,
      title: stored.title,
      status: stored.status as EventStatus,
      creator: stored.createdBy && row.creatorName ? { userId: stored.createdBy, name: row.creatorName } : null,
      values,
      options,
      impact: impact ?? { responses: 0, registrations: 0, attendance: 0 }
    }
  }).catch((error: unknown) => {
    if (error instanceof AuthorizationDeniedError) return null
    throw error
  })
}
