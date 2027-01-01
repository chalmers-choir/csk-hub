import type { IsoDate } from "../dates"
import { organisationYearPeriod, POSITION_DEFINITIONS, type RuleYears } from "./catalogue"
import type { GroupType, PositionCode } from "./identifiers"

type Period = { startDate: IsoDate; endDate: IsoDate | null }

/** The part of a period when a rule applies, or null when that is none of it. */
export function duringYears({ firstYear, lastYear }: RuleYears, { startDate, endDate }: Period): Period | null {
  const from = firstYear === undefined ? startDate : organisationYearPeriod(firstYear).startDate
  const until = lastYear === undefined ? endDate : organisationYearPeriod(lastYear).endDate
  const start = from > startDate ? from : startDate
  const end = until !== null && (endDate === null || until < endDate) ? until : endDate
  return end === null || start < end ? { startDate: start, endDate: end } : null
}

/** Whether a rule applies in an Organisational year. */
export function appliesIn(years: RuleYears, year: number) {
  return duringYears(years, organisationYearPeriod(year)) !== null
}

/** What a tenure of a Position grants, and when: each grant lasts for the part of the tenure that its years cover. */
export function grantsDuring(positionCode: PositionCode, tenure: Period): ({ groupType: GroupType } & Period)[] {
  return POSITION_DEFINITIONS[positionCode].grants.flatMap(({ groupType, ...years }) => {
    const period = duringYears(years, tenure)
    return period ? [{ groupType, ...period }] : []
  })
}
