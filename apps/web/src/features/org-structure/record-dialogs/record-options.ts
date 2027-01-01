import type { MemberHistory } from "@csk-hub/api-client"
import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import {
  appliesIn,
  currentOrganisationYear,
  GROUP_POLICIES,
  GroupType,
  organisationYearPeriod,
  POSITION_DEFINITIONS,
  type PositionCode
} from "@csk-hub/shared/core/org-structure"
import { divisionsOf, isVoiceDivision, type VoiceDivision } from "@csk-hub/shared/features/voice/model"

/** A dialog that the page around it opens and closes. */
export type DialogState = { open: boolean; onOpenChange: (open: boolean) => void }

/** CSK's earliest years, for backfilling: far enough back for anyone who gets an account. */
const FIRST_YEAR = 1950

/** Every year a record can be added in, newest first: up to the next one. */
export function recordableYears(today: IsoDate) {
  const last = currentOrganisationYear(today) + 1
  return Array.from({ length: last - FIRST_YEAR + 1 }, (_, index) => last - index)
}

/** The recordable years that a Position exists in, newest first. */
export function yearsOf(code: PositionCode, today: IsoDate) {
  return recordableYears(today).filter((year) => appliesIn(POSITION_DEFINITIONS[code], year))
}

/** A year's first and last days, as a form holds them. */
export function yearDates(year: number) {
  const { startDate, endDate } = organisationYearPeriod(year)
  return { startDate, lastDay: addDays(endDate, -1) }
}

export function isAnnual(code: PositionCode) {
  return POSITION_DEFINITIONS[code].endPolicy === "annual"
}

/** What a Position is held in, which decides how the form asks for it. */
export function contextKind(code: PositionCode) {
  switch (POSITION_DEFINITIONS[code].context) {
    case GroupType.Choir:
      return "choir"
    case GroupType.Section:
      return "section"
    case GroupType.GigGroup:
      return "gig-group"
    default:
      return "year"
  }
}

/** The Voice divisions a Choir's Sections sing. */
export function choirDivisions(choir: MemberHistory["choirs"][number]): VoiceDivision[] {
  return choir.sections.flatMap(({ voice }) => (isVoiceDivision(voice) ? [voice] : divisionsOf(voice)))
}

/** The Sections this person has ever sung in, which are the only ones a Stämförälder can be held in. */
export function sectionsSungIn(history: MemberHistory) {
  const ids = new Set(history.placements.flatMap(({ voices }) => voices.map(({ sectionId }) => sectionId)))
  return history.choirs.flatMap((choir) =>
    choir.sections.filter(({ id }) => ids.has(id)).map((section) => ({ ...section, choirName: choir.name }))
  )
}

/** The gig groups this person has sung in, which are the only ones a Gigledare can be held in. */
export function gigGroupsSungIn(history: MemberHistory) {
  const ids = new Set(history.memberships.map(({ groupId }) => groupId))
  return history.groups.filter(({ id, type }) => type === GroupType.GigGroup && ids.has(id))
}

/** The committees renewed every year, which a membership names by type and year. */
export const ANNUAL_COMMITTEES = (Object.keys(GROUP_POLICIES) as GroupType[]).filter(
  (type) => GROUP_POLICIES[type].lifetime === "annual" && GROUP_POLICIES[type].directMembership !== "no"
)
