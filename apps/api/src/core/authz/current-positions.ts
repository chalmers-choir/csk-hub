import { periodIncludes, stockholmToday } from "@csk-hub/shared/core/dates"
import { type PositionCode } from "@csk-hub/shared/core/org-structure"
import type {
  AuthorizationActor,
  GroupAttributes,
  GroupMembershipAttributes,
  OrganisationFacts,
  PositionAppointmentAttributes
} from "./model"

type CurrentPosition = { positionCode: PositionCode; group: GroupAttributes }

/** The Positions the actor holds today, each with its context Group. Archived Groups give no authority. */
export function currentPositions(
  actor: AuthorizationActor,
  { groups, positionAppointments }: OrganisationFacts
): CurrentPosition[] {
  const today = stockholmToday()

  return positionAppointments
    .filter((appointment) => appointment.userId === actor.userId && periodIncludes(appointment, today))
    .flatMap(({ positionCode, contextGroupId }) => {
      const group = groups.find(({ id }) => id === contextGroupId)
      return group?.active ? [{ positionCode, group }] : []
    })
}

/** Whether the actor is in exactly this Group today, directly or through a Position. */
export function isCurrentMember(
  actor: AuthorizationActor,
  memberships: readonly GroupMembershipAttributes[],
  groupId: string,
  today = stockholmToday()
): boolean {
  return memberships.some(
    (membership) =>
      membership.userId === actor.userId && membership.groupId === groupId && periodIncludes(membership, today)
  )
}

/** Whether the actor holds a Position today in exactly this Group; no authority follows Choir ownership or links. */
export function holdsCurrentPosition(
  actor: AuthorizationActor,
  positionAppointments: readonly PositionAppointmentAttributes[],
  groupId: string,
  today = stockholmToday()
): boolean {
  return positionAppointments.some(
    (appointment) =>
      appointment.userId === actor.userId &&
      appointment.contextGroupId === groupId &&
      periodIncludes(appointment, today)
  )
}
