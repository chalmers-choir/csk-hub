import { NOBODY_ELSE, type Visibility } from "@csk-hub/shared/shared/visibility"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import {
  type EventType,
  OFFICIAL_EVENT_TYPES,
  type OfficialEventType,
  officialTypeOf
} from "@csk-hub/shared/features/events/model"
import { and, eq, exists, inArray, isNull, or, type SQL, sql } from "drizzle-orm"
import { AuthorizationDeniedError, type AuthorizationActor, type RequestAuthorization } from "@/core/authz"
import type { AudienceTarget } from "@/core/authz/audience-target"
import { canManageConcertsOf, canManageGigsOf } from "@/core/authz/event-policies"
import {
  addressablePastTypes,
  canAddressEveryYearOf,
  canAddressGroup,
  canAddressPateter,
  canManageWorkOf,
  isCurrentGroup,
  isPastGroup
} from "@/core/authz/group-policies"
import type { Database, Transaction } from "@/core/db"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import { group } from "@/core/db/schema/org-structure"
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

export type TargetInput = Pick<AudienceTarget, "groupId" | "voiceCapability" | "pastGroupType" | "includesSitting">

export function targetFacts(facts: GroupFacts, targets: readonly TargetInput[]) {
  return targets.map(({ groupId, voiceCapability, pastGroupType, includesSitting }) => ({
    groupId,
    groupType: facts.groups.find(({ id }) => id === groupId)?.type ?? null,
    voiceCapability: voiceCapability ?? null,
    pastGroupType: pastGroupType ?? null,
    includesSitting: includesSitting ?? false
  }))
}

/** The facts that decide whom the actor may address, with the committees they have been in. */
async function addressingFacts(tx: Transaction, { userId }: AuthorizationActor, facts: GroupFacts) {
  const memberships = await listMembershipsOfUser(tx, { userId, from: stockholmToday() })
  return { ...facts, memberships: memberships.map((membership) => ({ ...membership, userId })) }
}

/** An Event can also be for a later year's committee, whoever may address its sitting one. */
function mayInvite(
  actor: AuthorizationActor,
  target: GroupFacts["groups"][number],
  organiser: GroupFacts["groups"][number] | null,
  facts: GroupFacts
) {
  const mayAddressEveryYear = target.active && canAddressEveryYearOf(actor, target.type, facts)
  return mayAddressEveryYear || canAddressGroup(actor, target, organiser, facts)
}

/** The Groups an everyday Event may be for under each organiser, `""` being the actor, and the past committees. */
export async function addressableGroups(
  tx: Transaction,
  actor: AuthorizationActor,
  facts: GroupFacts,
  organiserIds: readonly string[]
) {
  const own = await addressingFacts(tx, actor, facts)
  const addressableFor = (organiser: GroupFacts["groups"][number] | null) =>
    own.groups.filter((target) => mayInvite(actor, target, organiser, own)).map(({ id }) => id)
  const byOrganiser: Record<string, string[]> = { "": addressableFor(null) }
  for (const id of organiserIds) byOrganiser[id] = addressableFor(findGroup(own, id))

  return {
    byOrganiser,
    pastIds: own.groups.filter((group) => canAddressPateter(actor, group, own)).map(({ id }) => id),
    pastTypes: addressablePastTypes(actor, own)
  }
}

type Addressed = { organiserGroupId: string | null; targets: readonly TargetInput[] }

/**
 * Whether the actor may address every Target that the Event doesn't already have under the same organiser. The
 * organisers of an official Event choose among all current Groups.
 */
async function mayAddressTargets(
  tx: Transaction,
  actor: AuthorizationActor,
  facts: GroupFacts,
  { proposed, stored }: { proposed: Addressed & { isOfficial: boolean }; stored?: Addressed }
) {
  const kept = stored?.organiserGroupId === proposed.organiserGroupId ? stored.targets : []
  const added = proposed.targets.filter(
    ({ groupId, pastGroupType }) =>
      !kept.some((target) => (pastGroupType ? target.pastGroupType === pastGroupType : target.groupId === groupId))
  )
  if (added.length === 0) return true

  const own = await addressingFacts(tx, actor, facts)
  const organiser = findGroup(own, proposed.organiserGroupId)
  const pastTypes = addressablePastTypes(actor, own)
  return added.every(({ groupId, pastGroupType }) => {
    if (pastGroupType) return pastTypes.includes(pastGroupType)
    const target = findGroup(own, groupId)
    // A Voice capability is open to all, and the command refuses a Group that doesn't exist.
    if (!target) return true
    return (proposed.isOfficial && !isPastGroup(target)) || mayInvite(actor, target, organiser, own)
  })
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
      const context = {
        ...eventGroupContext(facts, proposed?.organiserGroupId),
        type: proposed?.type ?? "Other",
        audienceAll: proposed?.audienceAll ?? false,
        targets: targetFacts(facts, proposed?.targets ?? []),
        isPersonal: !proposed?.organiserGroupId
      }
      const request = { action, context } as const
      access.requirePermission(request)
      const address = {
        organiserGroupId: proposed?.organiserGroupId ?? null,
        targets: proposed?.targets ?? [],
        isOfficial: officialTypeOf(context) !== null
      }
      if (!(await mayAddressTargets(tx, actor, facts, { proposed: address })))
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
              visibility: proposed?.visibility ?? resource?.visibility ?? NOBODY_ELSE,
              audienceAll: proposed?.audienceAll ?? resource?.audienceAll ?? false,
              targets: proposed?.targets ? targetFacts(facts, proposed.targets) : targets,
              isPersonal: !(proposed ?? resource)?.organiserGroupId
            }
          }
        } as const
        access.requirePermission(request)
        const address = {
          organiserGroupId: proposed?.organiserGroupId ?? null,
          targets: proposed?.targets ?? [],
          isOfficial: officialTypeOf(request.context.proposedEvent) !== null
        }
        const storedAddress = { organiserGroupId: resource?.organiserGroupId ?? null, targets: stored }
        if (!(await mayAddressTargets(tx, actor, facts, { proposed: address, stored: storedAddress })))
          throw new AuthorizationDeniedError(request, actor)
      } else {
        access.requirePermission({ action, context })
      }
    }
    return work(tx, actor.userId)
  })
}

/**
 * The Events the actor organises, or manages through a Group or as Konsertmästare/Gigmästare, as an SQL condition, so that no forbidden Event is
 * loaded. An Admin gets only what they would manage without the role.
 */
function managedByActor({ userId }: AuthorizationActor, facts: GroupFacts) {
  const actor = { userId, isAdmin: false }
  const groupIds = facts.groups.filter((group) => canManageWorkOf(actor, group, facts)).map(({ id }) => id)
  const concertOrganiserIds = facts.groups.filter(({ id }) => canManageConcertsOf(actor, id, facts)).map(({ id }) => id)
  const managesEveryConcert = canManageConcertsOf(actor, null, facts)
  const gigOrganiserIds = facts.groups.filter(({ id }) => canManageGigsOf(actor, id, facts)).map(({ id }) => id)
  const managesEveryGig = canManageGigsOf(actor, null, facts)

  return or(
    and(isNull(event.organiserGroupId), eq(event.createdBy, userId)),
    inArray(event.organiserGroupId, groupIds),
    and(
      eq(event.type, "Concert"),
      managesEveryConcert ? undefined : inArray(event.organiserGroupId, concertOrganiserIds)
    ),
    and(eq(event.type, "Gig"), managesEveryGig ? undefined : inArray(event.organiserGroupId, gigOrganiserIds))
  )
}

/** What the actor finds under My Events. An Admin also finds what they created for others. */
export function ownEvents(actor: AuthorizationActor, facts: GroupFacts) {
  const managed = managedByActor(actor, facts)
  return actor.isAdmin ? or(managed, eq(event.createdBy, actor.userId)) : managed
}

/** Events for one whole Choir and nobody else, as an SQL condition. */
export function isForOneChoir(database: Database, choirGroupId?: SQL | typeof event.organiserGroupId) {
  const choirTargets = database
    .select({ count: sql`1` })
    .from(eventTarget)
    .leftJoin(group, eq(group.id, eventTarget.groupId))
    .where(eq(eventTarget.eventId, event.id))
    .having(
      and(
        sql`count(*) = 1 and bool_and(${group.type} = ${GroupType.Choir})`,
        choirGroupId ? sql`bool_and(${eventTarget.groupId} = ${choirGroupId})` : undefined
      )
    )
  return exists(choirTargets)
}

/** The Rehearsals and Rephelger the actor manages by scheduling for a Choir, as an SQL condition. */
export function managedThroughSchedule(database: Database, access: EventAccess, facts: GroupFacts) {
  const isRehearsal = inArray(event.type, ["Rehearsal", "Rephelg"])
  if (access.can({ action: "event.scheduleRehearsals", context: facts })) {
    return and(isRehearsal, isForOneChoir(database))
  }
  return and(
    isRehearsal,
    inArray(event.organiserGroupId, scheduledChoirIds(access, facts)),
    isForOneChoir(database, event.organiserGroupId)
  )
}

/** The Groups the actor may choose as the organiser of a new Event, for everyday Events and for each official type. */
export function organiserChoices(access: EventAccess, facts: GroupFacts) {
  const organisersOf = (type: EventType) =>
    facts.groups
      .filter((group) => isCurrentGroup(group))
      .filter((group) => {
        const isChoir = group.type === GroupType.Choir
        const audience = { audienceAll: !isChoir, targets: isChoir ? targetFacts(facts, [{ groupId: group.id }]) : [] }
        return access.can({
          action: "event.create",
          context: { ...facts, group, type, isPersonal: false, ...audience }
        })
      })
      .map(({ id }) => id)

  return {
    everyday: organisersOf("Other"),
    official: Object.fromEntries(OFFICIAL_EVENT_TYPES.map((type) => [type, organisersOf(type)])) as Record<
      OfficialEventType,
      string[]
    >
  }
}

/** The official types that the actor has an Admin page for: those they create, or edit as a Choir's Dirigent. */
export function manageableOfficialTypes(access: EventAccess, facts: GroupFacts): OfficialEventType[] {
  const { official } = organiserChoices(access, facts)
  const schedules = mayUseRehearsalSchedule(access, facts)
  return OFFICIAL_EVENT_TYPES.filter((type) => {
    const isRehearsal = type === "Rehearsal" || type === "Rephelg"
    return access.actor?.isAdmin || official[type].length > 0 || (isRehearsal && schedules)
  })
}

export function mayUseRehearsalSchedule(access: EventAccess, facts: GroupFacts) {
  return (
    access.can({ action: "event.scheduleRehearsals", context: facts }) || scheduledChoirIds(access, facts).length > 0
  )
}

/** Presentation hints only; command and read entrypoints establish authority independently. */
export async function getEventManagementCapabilities({ database, authorize }: EventsAccess) {
  return database.transaction(async (tx) => {
    const { access, actor, facts } = await getEventManagementScope(tx, authorize)
    const { official } = organiserChoices(access, facts)
    const own = await tx.select({ id: event.id }).from(event).where(ownEvents(actor, facts)).limit(1)
    return {
      hasOwnEvents: own.length > 0,
      canAdminister: access.can({ action: "event.administer" }),
      creatableOfficialTypes: OFFICIAL_EVENT_TYPES.filter((type) => official[type].length > 0),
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
  createdBy: string | null
  type: EventType
  targets: readonly TargetInput[]
}
type EventInstanceContext = ReturnType<typeof eventGroupContext> & {
  event: StoredEventFacts
  targets: ReturnType<typeof targetFacts>
}
