/** A calendar date, `YYYY-MM-DD`. Two of them compare in the order of their days. */
export type IsoDate = string

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isRealDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function isIsoDate(value: string): value is IsoDate {
  const match = ISO_DATE.exec(value)
  return match !== null && isRealDate(Number(match[1]), Number(match[2]), Number(match[3]))
}

export function addDays(date: IsoDate, days: number): IsoDate {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number]
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** Whether a date falls within a period. The end date is exclusive, and null means the period has no end. */
export function periodIncludes(period: { startDate: IsoDate; endDate: IsoDate | null }, date: IsoDate) {
  return period.startDate <= date && (period.endDate === null || period.endDate > date)
}

/** Whether adjacent and overlapping periods cover every date in a requested interval. */
export function periodsCoverPeriod(
  periods: readonly { startDate: IsoDate; endDate: IsoDate | null }[],
  target: { startDate: IsoDate; endDate: IsoDate | null }
) {
  let coveredUntil: IsoDate | null = target.startDate
  for (const period of periods.toSorted((left, right) => left.startDate.localeCompare(right.startDate))) {
    if (period.endDate !== null && period.endDate <= coveredUntil) continue
    if (period.startDate > coveredUntil) break
    if (period.endDate === null) return true
    coveredUntil = period.endDate
    if (target.endDate !== null && coveredUntil >= target.endDate) return true
  }
  return target.endDate !== null && coveredUntil !== null && coveredUntil >= target.endDate
}
