import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { isAdmin } from "./actors"
import { currentPositions } from "./current-positions"
import type { AuthorizationActor, AuthorizationPolicies, OrganisationFacts } from "./model"

export const organisationPolicies = {
  "org.manage": isAdmin,
  "org.manageGigGroups": canManageGigGroups
} satisfies Pick<AuthorizationPolicies, `org.${string}` & keyof AuthorizationPolicies>

/**
 * The Board's Gigmästare and every Choir's own Gigmästare manage all gig groups: name, archive, line-up and
 * Gigledare. Every other Position takes `org.manage`.
 */
function canManageGigGroups(actor: AuthorizationActor, organisation: OrganisationFacts): boolean {
  if (actor.isAdmin) return true

  return currentPositions(actor, organisation).some(({ positionCode, group }) => {
    const isBoardGigCoordinator =
      positionCode === PositionCode.OrganisationGigCoordinator && group.type === GroupType.Board
    const isChoirGigCoordinator = positionCode === PositionCode.ChoirGigCoordinator && group.type === GroupType.Choir

    return isBoardGigCoordinator || isChoirGigCoordinator
  })
}
