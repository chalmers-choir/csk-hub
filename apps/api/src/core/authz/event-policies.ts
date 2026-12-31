import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { isAdmin } from "./actors"
import { currentPositions } from "./current-positions"
import type { AudienceTarget } from "./audience-target"
import { inAudience } from "./event-audience"
import { groupPolicies } from "./group-policies"
import type { AuthorizationActor, AuthorizationPolicies, EventAttributes, PermissionContext } from "./model"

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

/** Managers see every Event they manage, Drafts included. The Audience sees it once it is published. */
function canViewEvent(actor: AuthorizationActor, context: PermissionContext["event.view"]): boolean {
  const { event, targets, audienceMemberships, now } = context
  if (!event) return false
  if (canManageEvent(actor, context)) return true
  if (event.status === "Draft") return false

  return inAudience(audienceMemberships, { startsAt: event.startsAt, targets }, now)
}

function canCreateEvent(actor: AuthorizationActor, organiser: PermissionContext["event.create"]): boolean {
  return actor.isAdmin || groupPolicies["group.manageEvents"](actor, organiser)
}

function canManageEvent(actor: AuthorizationActor, context: PermissionContext["event.manage"]): boolean {
  const { event, targets } = context
  if (!event) return false

  return (
    actor.isAdmin ||
    representsOrganiser(actor, context, event) ||
    canManageSeriesRehearsal(actor, context, event, targets)
  )
}

/** The change must leave an Event that the actor may still manage. */
function canUpdateEvent(actor: AuthorizationActor, context: PermissionContext["event.update"]): boolean {
  const { event, proposedOrganiser, proposedEvent } = context
  if (!event || !canManageEvent(actor, context)) return false

  const mayChangeOrganiser = representsOrganiser(actor, context, event) || canScheduleRehearsals(actor, context)
  if (mayChangeOrganiser && canCreateEvent(actor, proposedOrganiser)) return true

  const keepsOrganiser = (proposedOrganiser.group?.id ?? null) === event.organiserGroupId
  const proposedRehearsal = { ...event, type: proposedEvent.type }
  return keepsOrganiser && canManageSeriesRehearsal(actor, context, proposedRehearsal, proposedEvent.targets)
}

function representsOrganiser(
  actor: AuthorizationActor,
  context: PermissionContext["event.manage"],
  event: EventAttributes
): boolean {
  return event.organiserGroupId === context.group?.id && groupPolicies["group.manageEvents"](actor, context)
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
  return target?.groupType === GroupType.Choir && target.voiceFamily === null
}
