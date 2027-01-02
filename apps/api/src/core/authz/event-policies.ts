import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { type OfficialEventType, officialTypeOf } from "@csk-hub/shared/features/events/model"
import { MEMBERSHIP_STATUSES, type Visibility } from "@csk-hub/shared/shared/visibility"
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

/**
 * Which groups can organise each official type. This is a domain invariant, not an actor permission.
 */
const OFFICIAL_ORGANISERS: Record<OfficialEventType, readonly GroupType[]> = {
  Concert: [GroupType.ConcertCommittee, GroupType.Choir],
  Gig: [GroupType.GigCommittee, GroupType.Choir],
  Körmöte: [GroupType.Board],
  Social: [GroupType.SocialCommittee, GroupType.Board],
  Rehearsal: [GroupType.Board, GroupType.Choir],
  Rephelg: [GroupType.Choir, GroupType.Other]
}

/** Managers see every Event they manage, Drafts included. Those it is open to, or who hold a place, see it once published. */
function canViewEvent(actor: AuthorizationActor, context: PermissionContext["event.view"]): boolean {
  const { event, targets, member, holdsPlace, now } = context
  if (!event) return false
  if (canManageEvent(actor, context)) return true
  if (event.status === "Draft") return false

  return holdsPlace || isOpenTo(member, { ...event, targets }, now)
}

/** The actor (including an Admin) may only pick an organiser that can hold the official type. */
function eligibleOfficialOrganiser(
  officialType: OfficialEventType,
  group: PermissionContext["event.create"]["group"],
  targets: readonly AudienceTarget[]
): boolean {
  if (!group || !OFFICIAL_ORGANISERS[officialType].includes(group.type)) return false
  if (group.type === GroupType.Choir && (officialType === "Rehearsal" || officialType === "Rephelg")) {
    return targets[0]?.groupId === group.id && isChoirRehearsal(officialType, targets)
  }
  return true
}

/** Anyone creates an everyday Event as themselves, and whoever speaks for a Group one that the Group may hold. */
function canCreateEvent(actor: AuthorizationActor, context: PermissionContext["event.create"]): boolean {
  const { group, isPersonal } = context
  const officialType = officialTypeOf(context)
  if (isPersonal) return officialType === null
  if (!group) return false
  if (officialType !== null && !eligibleOfficialOrganiser(officialType, group, context.targets)) return false
  if (actor.isAdmin) return true
  if (group.type === GroupType.Choir) return group.active && canCreateForChoir(actor, group.id, context)
  return canRepresentGroup(actor, group, context)
}

/** Its Konsertmästare, Gigmästare or Dirigent organises the respective events; the Board schedules rehearsals too. */
function canCreateForChoir(
  actor: AuthorizationActor,
  choirId: string,
  context: PermissionContext["event.create"]
): boolean {
  if (context.type === "Concert") return canManageConcertsOf(actor, choirId, context)
  if (context.type === "Gig") return canManageGigsOf(actor, choirId, context)

  const isForThatChoir = context.targets[0]?.groupId === choirId
  return (
    isForThatChoir &&
    isChoirRehearsal(context.type, context.targets) &&
    canScheduleRehearsals(actor, { ...context, choirGroupId: choirId })
  )
}

function canManageEvent(actor: AuthorizationActor, context: PermissionContext["event.manage"]): boolean {
  const { event, targets } = context
  if (!event) return false

  return (
    actor.isAdmin ||
    managesOrganisersWork(actor, context, event) ||
    canManageConcert(actor, context, event) ||
    canManageGig(actor, context, event) ||
    canManageChoirRehearsal(actor, context, event, targets)
  )
}

/** Whether the proposed visibility reaches a Choir or a membership status that the current one doesn't. */
function addsReaders(proposed: Visibility, current: Visibility): boolean {
  const reachesSomeone = (proposed.csk || proposed.choirs.length > 0) && MEMBERSHIP_STATUSES.some((s) => proposed[s])
  if (!reachesSomeone) return false

  const addsChoir = !current.csk && (proposed.csk || proposed.choirs.some((choir) => !current.choirs.includes(choir)))
  const addsStatus = MEMBERSHIP_STATUSES.some((status) => proposed[status] && !current[status])
  return addsChoir || addsStatus
}

/** The change must leave an Event that the actor may still manage. */
function canUpdateEvent(actor: AuthorizationActor, context: PermissionContext["event.update"]): boolean {
  const { event, proposedOrganiser, proposedEvent } = context
  if (!event || !canManageEvent(actor, context)) return false

  const officialType = officialTypeOf(proposedEvent)
  if (officialType !== null) {
    if (proposedEvent.isPersonal) return false
    const changesOfficialOrganiser =
      (proposedOrganiser?.id ?? null) !== event.organiserGroupId ||
      officialType !== officialTypeOf({ ...event, targets: context.targets })
    // Legacy Events remain manageable, but no one may create a new invalid combination.
    if (changesOfficialOrganiser && !eligibleOfficialOrganiser(officialType, proposedOrganiser, proposedEvent.targets))
      return false
    if (
      proposedOrganiser?.type === GroupType.Choir &&
      (officialType === "Rehearsal" || officialType === "Rephelg") &&
      !eligibleOfficialOrganiser(officialType, proposedOrganiser, proposedEvent.targets)
    )
      return false
  }
  // Without a Group it would belong to its creator, so only they can take the Group off.
  const losesGroup = proposedEvent.isPersonal && event.organiserGroupId !== null
  if (losesGroup && event.createdBy !== actor.userId) return false
  if (actor.isAdmin) return true

  // Turning an Event into an official one counts as creating it.
  const becomesOfficial =
    officialType !== null && officialType !== officialTypeOf({ ...event, targets: context.targets })
  const mayCreateProposed = canCreateEvent(actor, { ...context, ...proposedEvent, group: proposedOrganiser })
  if (becomesOfficial && !mayCreateProposed) return false

  const organiserGroupId = proposedOrganiser?.id ?? null
  if (organiserGroupId === event.organiserGroupId) {
    const changed = { ...event, type: proposedEvent.type }
    // Scheduling a Choir's rehearsals doesn't include showing them to the rest of CSK.
    if (addsReaders(proposedEvent.visibility, event.visibility)) {
      return (
        managesOrganisersWork(actor, context, changed) ||
        canManageConcert(actor, context, changed) ||
        canManageGig(actor, context, changed)
      )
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
    canManageGig(actor, context, event) ||
    canScheduleRehearsals(actor, context)
  return mayChangeOrganiser && mayCreateProposed
}

function managesOrganisersWork(
  actor: AuthorizationActor,
  context: PermissionContext["event.manage"],
  event: EventAttributes
): boolean {
  if (event.organiserGroupId === null) return event.createdBy === actor.userId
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

function canManageGig(
  actor: AuthorizationActor,
  organisation: OrganisationFacts,
  { type, organiserGroupId }: EventAttributes
): boolean {
  return type === "Gig" && canManageGigsOf(actor, organiserGroupId, organisation)
}

/** The Board's Gigmästare manages Gigs, and a Choir's Gigmästare those organised by their own Choir. */
export function canManageGigsOf(
  actor: AuthorizationActor,
  organiserGroupId: string | null,
  organisation: OrganisationFacts
): boolean {
  return currentPositions(actor, organisation).some(({ positionCode, group }) => {
    const isOwnChoir = positionCode === PositionCode.ChoirGigCoordinator && group.id === organiserGroupId
    return positionCode === PositionCode.OrganisationGigCoordinator || isOwnChoir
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
function canManageChoirRehearsal(
  actor: AuthorizationActor,
  context: PermissionContext["event.manage"],
  event: EventAttributes,
  targets: readonly AudienceTarget[]
): boolean {
  if (!isChoirRehearsal(event.type, targets)) return false

  const isOrganisedByItsChoir = targets[0]?.groupId === event.organiserGroupId
  const choirGroupId = isOrganisedByItsChoir ? (event.organiserGroupId ?? undefined) : undefined
  return canScheduleRehearsals(actor, { ...context, choirGroupId })
}

/** A Rehearsal or Rephelg for one whole Choir and nobody else. */
function isChoirRehearsal(type: EventAttributes["type"], targets: readonly AudienceTarget[]): boolean {
  if (type !== "Rehearsal" && type !== "Rephelg") return false
  return targets.length === 1 && targets[0]?.groupType === GroupType.Choir
}
