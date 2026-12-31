import type { IsoDate } from "@csk-hub/shared/core/dates"
import { type AnyColumn, and, gt, isNull, lt, lte, or } from "drizzle-orm"

/*
 * Conditions on a stored period, such as a Membership or an appointment. Its end is exclusive, and
 * a null end means the period has none.
 */

type PeriodColumns = { startDate: AnyColumn; endDate: AnyColumn }

/** The period includes the date. */
export function activeOn(period: PeriodColumns, date: IsoDate) {
  return and(lte(period.startDate, date), endsAfter(period, date))
}

/** The period includes the date or begins later. */
export function endsAfter(period: PeriodColumns, date: IsoDate) {
  return or(isNull(period.endDate), gt(period.endDate, date))
}

/** The two periods share at least one day. */
export function overlapping(period: PeriodColumns, other: { startDate: IsoDate; endDate: IsoDate | null }) {
  return and(
    endsAfter(period, other.startDate),
    other.endDate === null ? undefined : lt(period.startDate, other.endDate)
  )
}
