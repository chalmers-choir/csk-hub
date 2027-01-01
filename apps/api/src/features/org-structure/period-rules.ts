import type { IsoDate } from "@csk-hub/shared/core/dates"
import { organisationYearPeriod } from "@csk-hub/shared/core/org-structure"
import type { GroupRow } from "./lookup"
import { RuleViolation, requireDate } from "./operation"

/* The dates of Memberships and tenures. An end date is exclusive, and null means there is none. */

export type Period = { startDate: IsoDate; endDate: IsoDate | null }

/** The dates to store. Without an end, participation in an annual Group ends with its year. */
export function periodToStore(
  input: { startDate: IsoDate; endDate?: IsoDate | null },
  organisationYear: number | null
): Period {
  const startDate = requireDate(input.startDate)
  if (input.endDate === undefined) {
    return { startDate, endDate: organisationYear === null ? null : organisationYearPeriod(organisationYear).endDate }
  }
  return { startDate, endDate: input.endDate === null ? null : requireDate(input.endDate) }
}

/** A period lasts at least a day, and an annual one stays within its year. */
export function requireValidPeriod({ startDate, endDate }: Period, organisationYear: number | null) {
  if (endDate !== null && endDate <= startDate) throw new RuleViolation("period-conflict")
  if (organisationYear === null) return

  const year = organisationYearPeriod(organisationYear)
  const withinYear = startDate >= year.startDate && endDate !== null && endDate <= year.endDate
  if (!withinYear) throw new RuleViolation("period-conflict")
}

/** An archived Group takes only periods that are already over. */
export function requireOpenGroup(group: GroupRow, period: Period, today: IsoDate) {
  if (!group.active && !isOver(period, today)) throw new RuleViolation("group-archived")
}

export function isOver({ endDate }: Period, today: IsoDate) {
  return endDate !== null && endDate <= today
}

export function overlaps(a: Period, b: Period) {
  return (a.endDate === null || b.startDate < a.endDate) && (b.endDate === null || a.startDate < b.endDate)
}
