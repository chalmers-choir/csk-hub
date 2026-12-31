import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { EventType } from "@csk-hub/shared/features/events/model"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { eq } from "drizzle-orm"
import type { RequestAuthorization } from "@/core/authz"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database, Transaction } from "@/core/db"
import { event, eventTarget } from "@/core/db/schema/events"
import { getGroupAuthorizationFacts, lockGroupAuthorizationFacts } from "@/features/org-structure"

/**
 * Resolves the request's actor afresh on a connection, as `forCurrentRequest` of
 * `createAuthorization` does: the HTTP layer binds it to the request's validated session.
 */
export type EventAuthorizer = (connection: Database) => Promise<RequestAuthorization>

/** What every protected Events read and command runs with. */
export type EventsAccess = { database: Database; authorize: EventAuthorizer }

type EventAccess = RequestAuthorization
export type GroupFacts = Awaited<ReturnType<typeof getGroupAuthorizationFacts>>
type EventAction = "event.manage" | "event.update" | "event.changeStatus" | "event.delete"

export async function getEventManagementScope(
  database: Parameters<typeof lockGroupAuthorizationFacts>[0],
  authorize: EventAuthorizer,
  { includeRehearsalSchedule = false, actualGroupsOnly = false } = {}
) {
  const access = await authorize(database)
  const actor = access.requirePermission({ action: "app.access" })
  const initial = await getGroupAuthorizationFacts(database, actor.userId)
  const ids = [
    ...managedEventGroupIds(access, initial, { actualGroupsOnly }),
    ...(includeRehearsalSchedule ? rehearsalGroupIds(initial) : [])
  ]
  const facts = await lockGroupAuthorizationFacts(database, {
    userId: actor.userId,
    groupIds: actor.isAdmin && !actualGroupsOnly ? [] : ids
  })
  // A relationship gained while waiting for the User lock is picked up next time; never
  // grant a collection read for a Group whose archive lock this operation did not acquire.
  if (!actor.isAdmin || actualGroupsOnly) facts.groups = facts.groups.filter(({ id }) => ids.includes(id))
  return { access, facts }
}

export function eventGroupContext(facts: GroupFacts, groupId: string | null | undefined) {
  return {
    group: facts.groups.find(({ id }) => id === groupId) ?? null,
    groups: facts.groups,
    positionAppointments: facts.positionAppointments
  }
}

/** The Board groups the actor holds a Position in, whose archival would end the Board's authority. */
function boardGroupIds(facts: GroupFacts) {
  const boards = new Set(facts.groups.filter(({ type }) => type === GroupType.Board).map(({ id }) => id))
  return facts.positionAppointments.flatMap(({ contextGroupId }) =>
    boards.has(contextGroupId) ? [contextGroupId] : []
  )
}

function rehearsalGroupIds(facts: GroupFacts) {
  const choirs = new Set(facts.groups.filter(({ type }) => type === GroupType.Choir).map(({ id }) => id))
  return [
    ...boardGroupIds(facts),
    ...facts.positionAppointments
      .filter(
        ({ positionCode, contextGroupId }) => positionCode === PositionCode.Conductor && choirs.has(contextGroupId)
      )
      .map(({ contextGroupId }) => contextGroupId)
  ]
}

function scheduledChoirIds(access: EventAccess, facts: GroupFacts) {
  return facts.groups
    .filter(
      ({ id, type, active }) =>
        type === GroupType.Choir &&
        active &&
        access.can({ action: "event.scheduleRehearsals", context: { ...facts, choirGroupId: id } })
    )
    .map(({ id }) => id)
}

type TargetInput = { groupId: string | null; voiceFamily: string | null }

export function targetFacts(facts: GroupFacts, targets: readonly TargetInput[]) {
  return targets.map(({ groupId, voiceFamily }) => ({
    groupId,
    groupType: facts.groups.find(({ id }) => id === groupId)?.type ?? null,
    voiceFamily: voiceFamily as VoiceFamily | null
  }))
}

/**
 * Authorize and execute in one transaction. Relationship locks precede Event locks; after
 * observing an Event, recheck its locked organiser so a concurrent reassignment cannot grant
 * access. A changed organiser fails closed; the caller can retry with current facts.
 * Supplying a proposed organiser checks both sides of an update, including removing one. An
 * update that proposes no type or Targets keeps the Event's own.
 */
export async function withEventPermission<T>(
  { database, authorize }: EventsAccess,
  {
    action,
    eventId,
    proposed
  }: {
    action: EventAction | "event.create"
    eventId: string | null
    proposed?: { organiserGroupId: string | null; type?: EventType; targets?: readonly TargetInput[] }
  },
  work: (database: Transaction, actorId: string) => Promise<T>
): Promise<T> {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const [observed] = eventId
      ? await tx.select({ organiserGroupId: event.organiserGroupId }).from(event).where(eq(event.id, eventId))
      : []
    const organisers = [observed?.organiserGroupId, proposed?.organiserGroupId].filter((id): id is string =>
      Boolean(id)
    )
    // Board groups can grant access to an existing Event, so lock them with the organisers in one sorted batch.
    const initial = eventId ? await getGroupAuthorizationFacts(tx, actor.userId) : null
    const ids = [...organisers, ...(initial ? boardGroupIds(initial) : [])]
    const facts = await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds: ids })
    facts.positionAppointments = facts.positionAppointments.filter(({ contextGroupId }) => ids.includes(contextGroupId))
    const [resource] = eventId
      ? await tx
          .select()
          .from(event)
          .where(eq(event.id, eventId))
          .for(action === "event.manage" ? "share" : "update")
      : []
    if (action === "event.create") {
      access.requirePermission({ action, context: eventGroupContext(facts, proposed?.organiserGroupId) })
    } else {
      // If reassigned during lock acquisition, force fresh facts rather than using an unlocked Group.
      const stable = resource && resource.organiserGroupId === observed?.organiserGroupId
      const stored = resource
        ? await tx
            .select({ groupId: eventTarget.groupId, voiceFamily: eventTarget.voiceFamily })
            .from(eventTarget)
            .where(eq(eventTarget.eventId, resource.id))
        : []
      const targets = targetFacts(facts, stored)
      const context = {
        ...eventGroupContext(facts, resource?.organiserGroupId),
        event: stable ? resource : null,
        targets
      }
      if (action === "event.update") {
        access.requirePermission({
          action,
          context: {
            ...context,
            proposedOrganiser: eventGroupContext(
              facts,
              proposed ? proposed.organiserGroupId : resource?.organiserGroupId
            ),
            // Without a stored Event the policy denies before reading this; "Other" only fills the shape.
            proposedEvent: {
              type: proposed?.type ?? resource?.type ?? "Other",
              targets: proposed?.targets ? targetFacts(facts, proposed.targets) : targets
            }
          }
        })
      } else {
        access.requirePermission({ action, context })
      }
    }
    return work(tx, actor.userId)
  })
}

/** IDs usable as an SQL collection predicate; no forbidden Event is loaded before filtering. */
export function managedEventGroupIds(access: EventAccess, facts: GroupFacts, { actualGroupsOnly = false } = {}) {
  // The admin's Mine filter ignores the global override, while authorization and other uses
  // of this helper still use their real actor.
  const actor = actualGroupsOnly && access.actor ? { ...access.actor, isAdmin: false } : access.actor
  return facts.groups
    .filter((group) =>
      evaluatePermission(actor, {
        action: "event.create",
        context: { ...eventGroupContext(facts, group.id), group }
      })
    )
    .map(({ id }) => id)
}

export function mayUseRehearsalSchedule(access: EventAccess, facts: GroupFacts) {
  return (
    access.can({ action: "event.scheduleRehearsals", context: facts }) || scheduledChoirIds(access, facts).length > 0
  )
}

/** Presentation hints only; command and read entrypoints establish authority independently. */
export async function getEventManagementCapabilities({ database, authorize }: EventsAccess) {
  return database.transaction(async (tx) => {
    const { access, facts } = await getEventManagementScope(tx, authorize, { includeRehearsalSchedule: true })
    return {
      canCreate: access.actor?.isAdmin === true || managedEventGroupIds(access, facts).length > 0,
      canAdminister: access.can({ action: "event.administer" }),
      canScheduleRehearsals: mayUseRehearsalSchedule(access, facts)
    }
  })
}

/** Lock the Groups that grant schedule access before reading or writing Rehearsals. */
export async function withRehearsalSchedulePermission<T>(
  { database, authorize }: EventsAccess,
  selection: { choirGroupId: string | undefined } | "all",
  work: (database: Database, scope: RehearsalScheduleScope) => Promise<T>
): Promise<T> {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const initial = await getGroupAuthorizationFacts(tx, actor.userId)
    const groupIds = selection === "all" ? boardGroupIds(initial) : rehearsalGroupIds(initial)
    const facts = await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds })
    const scheduleFacts = {
      ...facts,
      positionAppointments: facts.positionAppointments.filter(({ contextGroupId }) => groupIds.includes(contextGroupId))
    }
    const unrestricted = access.can({ action: "event.scheduleRehearsals", context: scheduleFacts })
    const choirGroupIds = unrestricted ? null : scheduledChoirIds(access, scheduleFacts)
    const choirGroupId = selection === "all" ? undefined : selection.choirGroupId
    if (selection === "all" || choirGroupId !== undefined || choirGroupIds?.length === 0) {
      access.requirePermission({ action: "event.scheduleRehearsals", context: { ...scheduleFacts, choirGroupId } })
    }
    // A conductor's schedule uses the rehearsal grant even if they represent another Group elsewhere.
    const eventFacts = unrestricted ? facts : scheduleFacts
    const eventContext = (stored: StoredEventFacts) => ({
      ...eventGroupContext(eventFacts, stored.organiserGroupId),
      event: stored,
      targets: targetFacts(facts, stored.targets)
    })
    return work(tx, { access, actorId: actor.userId, choirGroupIds, eventContext })
  })
}

export type RehearsalScheduleScope = {
  access: EventAccess
  actorId: string
  choirGroupIds: string[] | null
  eventContext: (stored: StoredEventFacts) => EventInstanceContext
}

type StoredEventFacts = {
  id: string
  organiserGroupId: string | null
  type: EventType
  seriesId: string | null
  targets: readonly TargetInput[]
}
type EventInstanceContext = ReturnType<typeof eventGroupContext> & {
  event: StoredEventFacts
  targets: ReturnType<typeof targetFacts>
}
