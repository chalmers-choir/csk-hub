import { addDays, type IsoDate } from "../dates"
import { isNamedCommittee, organisationYearPeriod } from "./catalogue"
import type { GroupType } from "./identifiers"

export function annualAppointmentDefaults(availableYears: readonly number[], today: IsoDate) {
  const year = currentOrganisationYear(today)
  const nextPreparedYear = availableYears
    .filter((availableYear) => availableYear > year)
    .sort((left, right) => left - right)[0]
  const selectedYear = availableYears.includes(year) ? year : (nextPreparedYear ?? availableYears[0])
  if (selectedYear === undefined) return null
  const period = organisationYearPeriod(selectedYear)
  return {
    year: selectedYear,
    startDate: today >= period.startDate && today < period.endDate ? today : period.startDate,
    lastDay: addDays(period.endDate, -1),
    min: period.startDate,
    max: addDays(period.endDate, -1)
  }
}

/** Organisational years run July to June. */
export function currentOrganisationYear(today: IsoDate) {
  return Number(today.slice(0, 4)) - (today.slice(5) < "07-01" ? 1 : 0)
}

/** Whether a Group of this Organisational year has members on the date. A Group without a year always may. */
export function isInOrganisationYear(organisationYear: number | null, date: IsoDate) {
  return organisationYear === null || organisationYear === currentOrganisationYear(date)
}

/** Whether the year had ended by the date. */
export function isPastOrganisationYear(organisationYear: number | null | undefined, date: IsoDate) {
  return organisationYear != null && organisationYear < currentOrganisationYear(date)
}

export type CommitteeEnd = {
  type?: GroupType
  /** The year of an annual Group. */
  organisationYear?: number | null
  archivedOn?: IsoDate | null
}

/** Whether a committee was over by the date, because its year had ended or it was archived. Its members are pateter. */
export function isPastCommittee({ type, organisationYear, archivedOn }: CommitteeEnd, date: IsoDate) {
  if (organisationYear != null) return isPastOrganisationYear(organisationYear, date)
  return type !== undefined && isNamedCommittee(type) && archivedOn != null && archivedOn <= date
}

/** A year is named by its first July, in four digits, and so is the July that ends it. */
export function isOrganisationYear(year: number) {
  return Number.isInteger(year) && year >= 1000 && year <= 9998
}

/** Any past year can be recorded, but only one coming year at a time can be prepared. */
export function isAllowedOrganisationYear(year: number, today: IsoDate) {
  return isOrganisationYear(year) && year <= currentOrganisationYear(today) + 1
}

/** How people write a year, such as 26/27. */
export function yearLabel(year: number) {
  return `${String(year).slice(-2)}/${String(year + 1).slice(-2)}`
}
