import { cskToday, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { AuthorizationActor, AuthorizationPolicies, PermissionContext } from "./model"

function canAdminister(actor: AuthorizationActor): boolean {
  return actor.isAdmin
}

function canManageGigGroups(
  actor: AuthorizationActor,
  { groups, positionAppointments }: PermissionContext["org.manageGigGroups"]
) {
  const today = cskToday()
  return (
    actor.isAdmin ||
    positionAppointments.some(
      (position) =>
        position.userId === actor.userId &&
        position.startDate <= today &&
        (position.endDate === null || position.endDate > today) &&
        groups.some(
          (group) =>
            group.id === position.contextGroupId &&
            group.active &&
            ((position.positionCode === PositionCode.OrganisationGigCoordinator && group.type === GroupType.Board) ||
              (position.positionCode === PositionCode.ChoirGigCoordinator && group.type === GroupType.Choir))
        )
    )
  )
}

/** Account-specific safeguards still apply in their workflows. */
export const adminPolicies = {
  "oidcClient.manage": canAdminister,
  "admin.access": canAdminister,
  "event.administer": canAdminister,
  "org.manage": canAdminister,
  "org.manageGigGroups": canManageGigGroups,
  "user.administer": canAdminister,
  "notification.broadcast": canAdminister
} satisfies Pick<
  AuthorizationPolicies,
  | "oidcClient.manage"
  | "admin.access"
  | "event.administer"
  | "org.manage"
  | "org.manageGigGroups"
  | "user.administer"
  | "notification.broadcast"
>
