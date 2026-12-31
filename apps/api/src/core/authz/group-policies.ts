import { GroupType } from "@csk-hub/shared/core/org-structure"
import { holdsCurrentPosition } from "./current-positions"
import type { AuthorizationActor, AuthorizationPolicies, PermissionContext } from "./model"

/** Group authority is not permission to act on arbitrary Post or Event instances. */
export const groupPolicies = {
  "group.publishPost": canPublishPostAsGroup,
  "group.manageContent": canRepresentGroup,
  "group.manageEvents": canRepresentGroup,
  "group.manageMemberships": canAdministerGroup,
  "group.managePositions": canAdministerGroup
} satisfies Pick<AuthorizationPolicies, `group.${string}` & keyof AuthorizationPolicies>

/** Nobody publishes as a Choir, not even an Admin. */
function canPublishPostAsGroup(actor: AuthorizationActor, context: PermissionContext["group.publishPost"]): boolean {
  if (context.group?.type === GroupType.Choir) return false
  return canRepresentGroup(actor, context)
}

/** Position holders act for their own active Group. No Position represents a Choir, so only an Admin acts for one. */
function canRepresentGroup(
  actor: AuthorizationActor,
  { group, positionAppointments, today }: PermissionContext["group.publishPost"]
): boolean {
  if (!group?.active) return false
  if (actor.isAdmin) return true
  if (group.type === GroupType.Choir) return false

  return holdsCurrentPosition(actor, positionAppointments, group.id, today)
}

function canAdministerGroup(
  actor: AuthorizationActor,
  { group }: PermissionContext["group.manageMemberships" | "group.managePositions"]
): boolean {
  return actor.isAdmin && group?.active === true
}
