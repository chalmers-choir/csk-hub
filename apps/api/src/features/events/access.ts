import type { Visibility } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { EventType } from "@csk-hub/shared/features/events/model"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, eq, inArray, or } from "drizzle-orm"
import { AuthorizationDeniedError, type AuthorizationActor, type RequestAuthorization } from "@/core/authz"
import type { AudienceTarget } from "@/core/authz/audience-target"
import { canManageConcertsOf } from "@/core/authz/event-policies"
import {
  addressablePastTypes,
  canAddressPateter,
  canManageWorkOf,
  isCurrentGroup,
  isPastGroup
} from "@/core/authz/group-policies"
import type { Database, Transaction } from "@/core/db"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import {
  getGroupAuthorizationFacts,
  listMembershipsOfUser,
  lockGroupAuthorizationFacts,
  lockRepresentationFacts
} from "@/features/org-structure"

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

/** The actor with the facts of today, locked until the transaction ends. */
export async function getEventManagementScope(tx: Transaction, authorize: EventAuthorizer) {
  const access = await authorize(tx)
  const actor = access.requirePermission({ action: "app.access" })
  return { access, actor, facts: await lockRepresentationFacts(tx, { userId: actor.userId }) }
}

export function eventGroupContext(facts: GroupFacts, groupId: string | null | undefined) {
  return { ...facts, group: findGroup(facts, groupId) }
}

function findGroup(facts: GroupFacts, groupId: string | null | undefined) {
  return facts.groups.find(({ id }) => id === groupId) ?? null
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

type TargetInput = Pick<AudienceTarget, "groupId" | "voiceCapability" | "pastGroupType" | "includesSitting"> & {
  voiceFamily: string | null
}

export function targetFacts(facts: GroupFacts, targets: readonly TargetInput[]) {
  return targets.map(({ groupId, voiceFamily, voiceCapability, pastGroupType, includesSitting }) => ({
    groupId,
    groupType: facts.groups.find(({ id }) => id === groupId)?.type ?? null,
    voiceFamily: voiceFamily as VoiceFamily | null,
    voiceCapability: voiceCapability ?? null,
    pastGroupType: pastGroupType ?? null,
    includesSitting: includesSitting ?? false
  }))
}

/** The past committees whose pateter the actor may make an Event for, one by one and by type. */
export async function addressablePastGroups(tx: Transaction, actor: AuthorizationActor, facts: GroupFacts) {
  const { userId } = actor
  const memberships = await listMembershipsOfUser(tx, { userId, from: stockholmToday() })
  const own = { groups: facts.groups, memberships: memberships.map((membership) => ({ ...membership, userId })) }
  return {
    groupIds: facts.groups.filter((group) => canAddressPateter(actor, group, own)).map(({ id }) => id),
    types: addressablePastTypes(actor, own)
  }
}

/** Whether every past Group or type among the Targets is one the Event already had or one the actor may address. */
async function mayAddressPastGroups(
  tx: Transaction,
  actor: AuthorizationActor,
  facts: GroupFacts,
  { proposed = [], stored = [] }: { proposed?: readonly TargetInput[]; stored?: readonly TargetInput[] }
) {
  const addedTypes = proposed.flatMap(({ pastGroupType }) =>
    pastGroupType && !stored.some((target) => target.pastGroupType === pastGroupType) ? [pastGroupType] : []
  )
  const added = facts.groups.filter(
    (group) =>
      isPastGroup(group) &&
      proposed.some(({ groupId }) => groupId === group.id) &&
      !stored.some(({ groupId }) => groupId === group.id)
  )
  if (added.length === 0 && addedTypes.length === 0) return true

  const { groupIds, types } = await addressablePastGroups(tx, actor, facts)
  return added.every(({ id }) => groupIds.includes(id)) && addedTypes.every((type) => types.includes(type))
}

/**
 * Authorize and execute in one transaction. Relationship locks precede Event locks; after
 * observing an Event, recheck its locked organiser so a concurrent reassignment cannot grant
 * access. A changed organiser fails closed; the caller can retry with current facts.
 * Supplying a proposed organiser checks both sides of an update, including removing one. An
 * update that proposes no type, visibility or Targets keeps the Event's own.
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
    proposed?: {
      organiserGroupId: string | null
      type?: EventType
      visibility?: Visibility
      audienceAll?: boolean
      targets?: readonly TargetInput[]
      voiceCapabilityTargetsSupported?: boolean
    }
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
    const facts = await lockRepresentationFacts(tx, { userId: actor.userId, groupIds: organisers })
    const [resource] = eventId
      ? await tx
          .select()
          .from(event)
          .where(eq(event.id, eventId))
          .for(action === "event.manage" ? "share" : "update")
      : []
    if (action === "event.create") {
      const context = { ...eventGroupContext(facts, proposed?.organiserGroupId), type: proposed?.type ?? "Other" }
      const request = { action, context } as const
      access.requirePermission(request)
      if (!(await mayAddressPastGroups(tx, actor, facts, { proposed: proposed?.targets })))
        throw new AuthorizationDeniedError(request, actor)
    } else {
      // If reassigned during lock acquisition, force fresh facts rather than using an unlocked Group.
      const stable = resource && resource.organiserGroupId === observed?.organiserGroupId
      const stored = resource
        ? await tx
            .select({
              ...eventTargetColumns
            })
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
        const request = {
          action,
          context: {
            ...context,
            proposedOrganiser: findGroup(facts, proposed ? proposed.organiserGroupId : resource?.organiserGroupId),
            // Without a stored Event the policy denies before reading this; "Other" only fills the shape.
            proposedEvent: {
              type: proposed?.type ?? resource?.type ?? "Other",
              visibility: proposed?.visibility ?? resource?.visibility,
              audienceAll: proposed?.audienceAll ?? resource?.audienceAll ?? false,
              targets: proposed?.targets ? targetFacts(facts, proposed.targets) : targets
            }
          }
        } as const
        access.requirePermission(request)
        if (!(await mayAddressPastGroups(tx, actor, facts, { proposed: proposed?.targets, stored })))
          throw new AuthorizationDeniedError(request, actor)
        if (
          proposed?.voiceCapabilityTargetsSupported === false &&
          targets.some(({ voiceCapability }) => voiceCapability)
        )
          throw new AuthorizationDeniedError(request, actor)
      } else {
        access.requirePermission({ action, context })
      }
    }
    return work(tx, actor.userId)
  })
}

/**
 * The Events the actor manages through a Group or as Konsertmästare, as an SQL condition, so that no forbidden Event is
 * loaded. An Admin gets only what they would manage without the role.
 */
export function managedThroughGroups({ userId }: AuthorizationActor, facts: GroupFacts) {
  const actor = { userId, isAdmin: false }
  const groupIds = facts.groups.filter((group) => canManageWorkOf(actor, group, facts)).map(({ id }) => id)
  const concertOrganiserIds = facts.groups.filter(({ id }) => canManageConcertsOf(actor, id, facts)).map(({ id }) => id)
  const managesEveryConcert = canManageConcertsOf(actor, null, facts)

  return or(
    inArray(event.organiserGroupId, groupIds),
    and(
      eq(event.type, "Concert"),
      managesEveryConcert ? undefined : inArray(event.organiserGroupId, concertOrganiserIds)
    )
  )
}

/** The Groups the actor may choose as the organiser of a new Event: for any Event, or only for a Concert. */
export function organiserChoices(access: EventAccess, facts: GroupFacts) {
  const mayOrganise = (type: EventType) =>
    facts.groups
      .filter((group) => isCurrentGroup(group))
      .filter(({ id }) => access.can({ action: "event.create", context: { ...eventGroupContext(facts, id), type } }))
      .map(({ id }) => id)

  const anyEvent = mayOrganise("Other")
  return { anyEvent, onlyConcerts: mayOrganise("Concert").filter((id) => !anyEvent.includes(id)) }
}

export function mayCreateEvents(access: EventAccess, facts: GroupFacts) {
  const { anyEvent, onlyConcerts } = organiserChoices(access, facts)
  return access.actor?.isAdmin === true || anyEvent.length > 0 || onlyConcerts.length > 0
}

export function mayUseRehearsalSchedule(access: EventAccess, facts: GroupFacts) {
  return (
    access.can({ action: "event.scheduleRehearsals", context: facts }) || scheduledChoirIds(access, facts).length > 0
  )
}

/** Presentation hints only; command and read entrypoints establish authority independently. */
export async function getEventManagementCapabilities({ database, authorize }: EventsAccess) {
  return database.transaction(async (tx) => {
    const { access, facts } = await getEventManagementScope(tx, authorize)
    return {
      canCreate: mayCreateEvents(access, facts),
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
    // A conductor's schedule uses the rehearsal grant even if they represent another Group elsewhere.
    const scheduleFacts = {
      ...facts,
      memberships: [],
      positionAppointments: facts.positionAppointments.filter(({ contextGroupId }) => groupIds.includes(contextGroupId))
    }
    const unrestricted = access.can({ action: "event.scheduleRehearsals", context: scheduleFacts })
    const choirGroupIds = unrestricted ? null : scheduledChoirIds(access, scheduleFacts)
    const choirGroupId = selection === "all" ? undefined : selection.choirGroupId
    if (selection === "all" || choirGroupId !== undefined || choirGroupIds?.length === 0) {
      access.requirePermission({ action: "event.scheduleRehearsals", context: { ...scheduleFacts, choirGroupId } })
    }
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
