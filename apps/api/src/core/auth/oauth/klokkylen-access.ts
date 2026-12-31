import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { user } from "@/core/db/schema/auth"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"

/**
 * The roles the Klokkylen access claim group releases for a User: active Admins and current
 * members of this year's Sexmästeri, whether as Helpers or through the Sexmästare and Sexmästarinna
 * appointments. Empty when the User does not qualify, so the caller releases nothing rather than an
 * empty list.
 */
export async function klokkylenAccessRoles(database: Database, userId: string): Promise<string[]> {
  const [actor] = await database.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, userId))
  if (!actor || actor.banned) return []
  if (hasAdminRole(actor.role)) return ["klokkyl_admin"]

  const today = stockholmToday()
  const organisationYear = currentOrganisationYear(today)
  const [helper] = await database
    .select({ id: directMembership.id })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        eq(directMembership.userId, userId),
        eq(group.type, GroupType.SocialCommittee),
        eq(group.organisationYear, organisationYear),
        activeOn(directMembership, today)
      )
    )
    .limit(1)
  if (helper) return ["klokkyl_admin"]

  const [appointment] = await database
    .select({ id: positionAppointment.id })
    .from(positionAppointment)
    .where(
      and(
        eq(positionAppointment.userId, userId),
        inArray(positionAppointment.positionCode, [
          PositionCode.SocialCoordinator,
          PositionCode.DeputySocialCoordinator
        ]),
        eq(positionAppointment.organisationYear, organisationYear),
        activeOn(positionAppointment, today)
      )
    )
    .limit(1)

  return appointment ? ["klokkyl_admin"] : []
}
