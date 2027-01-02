import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"

/**
 * Current members of this year's Sexmästeri, whether as Helpers or through the Sexmästare and
 * Sexmästarinna appointments.
 */
export function currentSexmasteri(database: Database) {
  const today = stockholmToday()
  const organisationYear = currentOrganisationYear(today)
  const helpers = database
    .select({ userId: directMembership.userId })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(
      and(
        eq(group.type, GroupType.SocialCommittee),
        eq(group.organisationYear, organisationYear),
        activeOn(directMembership, today)
      )
    )
  const appointed = database
    .select({ userId: positionAppointment.userId })
    .from(positionAppointment)
    .where(
      and(
        inArray(positionAppointment.positionCode, [
          PositionCode.SocialCoordinator,
          PositionCode.DeputySocialCoordinator
        ]),
        eq(positionAppointment.organisationYear, organisationYear),
        activeOn(positionAppointment, today)
      )
    )
  return [helpers, appointed]
}
