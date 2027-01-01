import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { MEMBERSHIP_STATUSES } from "@csk-hub/shared/shared/visibility"
import { isAdmin } from "./actors"
import { currentPositions } from "./current-positions"
import type { AudienceTarget } from "./audience-target"
import { isOpenTo } from "./event-audience"
import { canManageWorkOf, canRepresentGroup } from "./group-policies"
import type {
  AuthorizationActor,
  AuthorizationPolicies,
  EventAttributes,
  OrganisationFacts,
  PermissionContext
} from "./model"

export const eventPolicies = {
  "event.view": canViewEvent,
  "event.create": canCreateEvent,
  "event.manage": canManageEvent,
  "event.update": canUpdateEvent,
  "event.changeStatus": canManageEvent,
  "event.delete": canManageEvent,
  "event.scheduleRehearsals": canScheduleRehearsals,
  "event.administer": isAdmin
} satisfies Pick<AuthorizationPolicies, `event.${string}` & keyof AuthorizationPolicies>

/** Managers see every Event they manage, Drafts included. Those it is open to, or who hold a place, see it once published. */
function canViewEvent(actor: AuthorizationActor, context: PermissionContext["event.view"]): boolean {
  const { event, targets, member, holdsPlace, now } = context
  if (!event) return false
  if (canManageEvent(actor, context)) return true
  if (event.status === "Draft") return false

  return holdsPlace || isOpenTo(member, { ...event, targets }, now)
}

/** Whoever speaks for the organiser. A Choir has nobody who does, so its Concerts have a rule of their own. */
function canCreateEvent(actor: AuthorizationActor, context: PermissionContext["event.create"]): boolean {
  const { group, type } = context
  if (actor.isAdmin || canRepresentGroup(actor, group, context)) return true

  const isActiveChoir = group?.type === GroupType.Choir && group.active
  return isActiveChoir && type === "Concert" && canManageConcertsOf(actor, group.id, context)
}

function canManageEvent(actor: AuthorizationActor, context: PermissionContext["event.manage"]): boolean {
  const { event, targets } = context
  if (!event) return false

  return (
    actor.isAdmin ||
    managesOrganisersWork(actor, context, event) ||
    canManageConcert(actor, context, event) ||
    canManageSeriesRehearsal(actor, context, event, targets)
  )
}

/** Whether the proposed visibility reaches a Choir or a membership status that the current one doesn't. */
function addsReaders(proposed: EventAttributes["visibility"], current: EventAttributes["visibility"]): boolean {
  if (!proposed) return false
  const reachesSomeone = (proposed.csk || proposed.choirs.length > 0) && MEMBERSHIP_STATUSES.some((s) => proposed[s])
  if (!reachesSomeone) return false
  if (!current) return true

  const addsChoir = !current.csk && (proposed.csk || proposed.choirs.some((choir) => !current.choirs.includes(choir)))
  const addsStatus = MEMBERSHIP_STATUSES.some((status) => proposed[status] && !current[status])
  return addsChoir || addsStatus
}

/** The change must leave an Event that the actor may still manage. */
function canUpdateEvent(actor: AuthorizationActor, context: PermissionContext["event.update"]): boolean {
  const { event, proposedOrganiser, proposedEvent } = context
  if (!event || !canManageEvent(actor, context)) return false
  if (actor.isAdmin) return true

  const organiserGroupId = proposedOrganiser?.id ?? null
  if (organiserGroupId === event.organiserGroupId) {
    const changed = { ...event, type: proposedEvent.type }
    const opensToEveryone = proposedEvent.audienceAll && !event.audienceAll
    // Scheduling a Choir's rehearsals doesn't include showing them to the rest of CSK.
    if (opensToEveryone || addsReaders(proposedEvent.visibility, event.visibility)) {
      return managesOrganisersWork(actor, context, changed) || canManageConcert(actor, context, changed)
    }
    return canManageEvent(actor, {
      ...context,
      group: proposedOrganiser,
      event: changed,
      targets: proposedEvent.targets
    })
  }

  // A Dirigent works with their Choir's rehearsals and can't hand one to another Group they are in.
  const mayChangeOrganiser =
    managesOrganisersWork(actor, context, event) ||
    canManageConcert(actor, context, event) ||
    canScheduleRehearsals(actor, context)
  return mayChangeOrganiser && canCreateEvent(actor, { ...context, group: proposedOrganiser, type: proposedEvent.type })
}

function managesOrganisersWork(
  actor: AuthorizationActor,
  context: PermissionContext["event.manage"],
  event: EventAttributes
): boolean {
  return event.organiserGroupId === context.group?.id && canManageWorkOf(actor, context.group, context)
}

function canManageConcert(
  actor: AuthorizationActor,
  organisation: OrganisationFacts,
  { type, organiserGroupId }: EventAttributes
): boolean {
  return type === "Concert" && canManageConcertsOf(actor, organiserGroupId, organisation)
}

/** The Första konsertmästare manages every Concert, and a Choir's Konsertmästare those their Choir organises. */
export function canManageConcertsOf(
  actor: AuthorizationActor,
  organiserGroupId: string | null,
  organisation: OrganisationFacts
): boolean {
  return currentPositions(actor, organisation).some(({ positionCode, group }) => {
    const isOwnChoir = positionCode === PositionCode.ChoirConcertMaster && group.id === organiserGroupId
    return positionCode === PositionCode.FirstConcertMaster || isOwnChoir
  })
}

/** Position holders on an active Board schedule for every Choir, and a Dirigent for their own. */
function canScheduleRehearsals(
  actor: AuthorizationActor,
  { groups, positionAppointments, choirGroupId }: PermissionContext["event.scheduleRehearsals"]
): boolean {
  if (actor.isAdmin) return true

  return currentPositions(actor, { groups, positionAppointments }).some(({ positionCode, group }) => {
    const isOnBoard = group.type === GroupType.Board
    const conductsChoir =
      positionCode === PositionCode.Conductor && group.type === GroupType.Choir && group.id === choirGroupId

    return isOnBoard || conductsChoir
  })
}

/** Whoever schedules a Choir's rehearsals manages them too. A Dirigent only does when the Choir is the organiser. */
function canManageSeriesRehearsal(
  actor: AuthorizationActor,
  context: PermissionContext["event.manage"],
  event: EventAttributes,
  targets: readonly AudienceTarget[]
): boolean {
  if (!isChoirSeriesRehearsal(event, targets)) return false

  const isOrganisedByItsChoir = targets[0]?.groupId === event.organiserGroupId
  const choirGroupId = isOrganisedByItsChoir ? (event.organiserGroupId ?? undefined) : undefined
  return canScheduleRehearsals(actor, { ...context, choirGroupId })
}

/** A Rehearsal from a Series, for one whole Choir and nobody else. */
function isChoirSeriesRehearsal(event: EventAttributes, targets: readonly AudienceTarget[]): boolean {
  if (event.type !== "Rehearsal" || event.seriesId === null) return false
  if (targets.length !== 1) return false

  const [target] = targets
  return target?.groupType === GroupType.Choir && target.voiceFamily === null && !target.voiceCapability
}
