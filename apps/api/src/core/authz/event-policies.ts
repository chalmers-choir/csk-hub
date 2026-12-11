import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AudienceTarget } from "./event-audience"
import { inAudience } from "./event-audience"
import { groupPolicies, holdsCurrentPosition } from "./group-policies"
import type { AuthorizationActor, AuthorizationPolicies, EventAttributes, PermissionContext } from "./model"

function canCreateEvent(actor: AuthorizationActor, context: PermissionContext["event.create"]): boolean {
  return actor.isAdmin || groupPolicies["group.manageEvents"](actor, context)
}

function canScheduleRehearsals(
  actor: AuthorizationActor,
  { groups, positionAppointments, choirGroupId }: PermissionContext["event.scheduleRehearsals"]
): boolean {
  if (actor.isAdmin) return true
  if (
    groups.some(
      (group) =>
        group.active && group.type === GroupType.Board && holdsCurrentPosition(actor, positionAppointments, group.id)
    )
  ) {
    return true
  }
  const choir = groups.find(({ id, type, active }) => id === choirGroupId && active && type === GroupType.Choir)
  return (
    choir !== undefined &&
    holdsCurrentPosition(
      actor,
      positionAppointments.filter(({ positionCode }) => positionCode === PositionCode.Conductor),
      choir.id
    )
  )
}

function isChoirSeriesRehearsal(
  event: Pick<EventAttributes, "type" | "seriesId">,
  targets: readonly AudienceTarget[]
): boolean {
  const [only] = targets
  return (
    event.type === "Rehearsal" &&
    event.seriesId !== null &&
    targets.length === 1 &&
    only?.groupType === GroupType.Choir &&
    only.voiceFamily === null &&
    !only.voiceCapability
  )
}

function canManageSeriesRehearsal(
  actor: AuthorizationActor,
  context: PermissionContext["event.read"],
  event: EventAttributes,
  targets: readonly AudienceTarget[]
): boolean {
  if (!isChoirSeriesRehearsal(event, targets)) return false
  const organiser = targets[0]?.groupId === event.organiserGroupId ? event.organiserGroupId : null
  return canScheduleRehearsals(actor, { ...context, choirGroupId: organiser ?? undefined })
}

function canManageOrganisedEvent(
  actor: AuthorizationActor,
  context: PermissionContext["event.read"],
  event: EventAttributes
): boolean {
  return event.organiserGroupId === context.group?.id && groupPolicies["group.manageEvents"](actor, context)
}

function canManageEvent(actor: AuthorizationActor, context: PermissionContext["event.read"]): boolean {
  const { event, targets } = context
  return (
    event !== null &&
    (actor.isAdmin ||
      canManageOrganisedEvent(actor, context, event) ||
      canManageSeriesRehearsal(actor, context, event, targets))
  )
}

function canUpdateEvent(actor: AuthorizationActor, context: PermissionContext["event.update"]): boolean {
  const { event, proposedOrganiser, proposedEvent } = context
  if (!event || !canManageEvent(actor, context)) return false
  if (
    canCreateEvent(actor, proposedOrganiser) &&
    (canManageOrganisedEvent(actor, context, event) || canScheduleRehearsals(actor, context))
  ) {
    return true
  }
  return (
    (proposedOrganiser.group?.id ?? null) === event.organiserGroupId &&
    canManageSeriesRehearsal(actor, context, { ...event, type: proposedEvent.type }, proposedEvent.targets)
  )
}

function canViewEvent(actor: AuthorizationActor, context: PermissionContext["event.view"]): boolean {
  return (
    context.event !== null &&
    (canManageEvent(actor, context) ||
      (context.event.status !== "Draft" &&
        inAudience(
          context.audienceMemberships,
          {
            startsAt: context.event.startsAt,
            targets: context.targets
          },
          context.now,
          context.voiceCapabilities
        )))
  )
}

export const eventPolicies = {
  "event.create": canCreateEvent,
  "event.read": canManageEvent,
  "event.view": canViewEvent,
  "event.update": canUpdateEvent,
  "event.changeStatus": canManageEvent,
  "event.delete": canManageEvent,
  "event.scheduleRehearsals": canScheduleRehearsals
} satisfies Pick<AuthorizationPolicies, Exclude<`event.${string}` & keyof AuthorizationPolicies, "event.administer">>
