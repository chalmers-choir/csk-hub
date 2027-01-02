import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType } from "@csk-hub/shared/core/org-structure"
import { and, eq } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { directMembership, group } from "@/core/db/schema/org-structure"

/** This year's Webmästeri. The Position catalogue gives it members through Direct Memberships only. */
export function currentWebmasteri(database: Database) {
  const today = stockholmToday()
  return [
    database
      .select({ userId: directMembership.userId })
      .from(directMembership)
      .innerJoin(group, eq(group.id, directMembership.groupId))
      .where(
        and(
          eq(group.type, GroupType.WebTeam),
          eq(group.organisationYear, currentOrganisationYear(today)),
          activeOn(directMembership, today)
        )
      )
  ]
}
