import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, PositionCode } from "@csk-hub/shared/core/org-structure"
import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { positionAppointment } from "@/core/db/schema/org-structure"

/** This year's Konsertmästare, of a Choir or of them all. */
export function currentKonsertmastare(database: Database) {
  const today = stockholmToday()
  return [
    database
      .select({ userId: positionAppointment.userId })
      .from(positionAppointment)
      .where(
        and(
          inArray(positionAppointment.positionCode, [PositionCode.FirstConcertMaster, PositionCode.ChoirConcertMaster]),
          eq(positionAppointment.organisationYear, currentOrganisationYear(today)),
          activeOn(positionAppointment, today)
        )
      )
  ]
}
