import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import {
  COMMITTEE_TYPES,
  currentOrganisationYear,
  isNamedCommittee,
  NAMED_COMMITTEE_TYPES,
  organisationYearPeriod
} from "@csk-hub/shared/core/org-structure"
import type { Committee } from "@csk-hub/shared/features/org-structure/model"
import { tenureStatus, yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm"
import type { Database } from "@/core/db"
import { directMembership, group } from "@/core/db/schema/org-structure"
import { listErasedMembers, listRosterMembers } from "./members"

/**
 * Every committee of a year with its independent members, then the committees without a year: the active ones, or in a
 * finished year those that had members then. A committee whose year is not set up is listed without a Group.
 * Deactivated Users are left out, except in a finished year.
 */
export async function listCommittees(database: Database, year: number, today: IsoDate): Promise<Committee[]> {
  const finished = yearPhase(year, today) === "ended"
  const groups = await database
    .select()
    .from(group)
    .where(
      and(
        inArray(group.type, [...COMMITTEE_TYPES, ...NAMED_COMMITTEE_TYPES]),
        or(
          eq(group.organisationYear, year),
          and(isNull(group.organisationYear), finished ? undefined : eq(group.active, true))
        )
      )
    )
    .orderBy(asc(group.name))
  const lastDayOfYear = addDays(organisationYearPeriod(year).endDate, -1)
  const members = await listRosterMembers(
    database,
    groups.map(({ id }) => id),
    finished ? lastDayOfYear : today
  )
  const erased = finished
    ? await listErasedMembers(
        database,
        groups.map(({ id }) => id)
      )
    : []
  const everyoneIn = (groupId: string | null) => members.filter((member) => member.groupId === groupId)
  const currentIn = (groupId: string | null) =>
    everyoneIn(groupId).filter((member) => !member.deactivated && tenureStatus(member, today) !== "ended")

  const committees = COMMITTEE_TYPES.map((type): Committee => {
    const groupId = groups.find((candidate) => candidate.type === type)?.id ?? null
    return {
      key: type,
      type,
      groupId,
      name: null,
      organisationYear: year,
      active: true,
      members: finished ? everyoneIn(groupId) : currentIn(groupId),
      erased: erased.filter((member) => member.groupId === groupId).map(({ period }) => period)
    }
  })
  const named = groups.flatMap((candidate): Committee[] => {
    const { id, type, name, active } = candidate
    if (!isNamedCommittee(type)) return []
    const wasInIt = (period: Period) => lastedInto(year, candidate, period)
    return [
      {
        key: id,
        type,
        groupId: id,
        name,
        organisationYear: null,
        active,
        members: finished ? everyoneIn(id).filter(wasInIt) : currentIn(id),
        erased: erased.filter(({ groupId, period }) => groupId === id && wasInIt(period)).map(({ period }) => period)
      }
    ]
  })
  const shown = finished ? named.filter((committee) => committee.members.length + committee.erased.length > 0) : named
  return [...committees, ...shown]
}

type Period = { startDate: IsoDate; endDate: IsoDate | null }

/** Archiving leaves a Membership open, so it lasted until then at most. Null when it is still going on. */
function endOfMembership(archivedOn: IsoDate | null, { endDate }: Pick<Period, "endDate">) {
  if (!archivedOn || !endDate) return archivedOn ?? endDate
  return archivedOn < endDate ? archivedOn : endDate
}

/** Whether a Membership of a committee without a year covers some day of the year. */
function lastedInto(year: number, { archivedOn }: { archivedOn: IsoDate | null }, period: Period) {
  const { startDate, endDate } = organisationYearPeriod(year)
  const end = endOfMembership(archivedOn, period)
  return period.startDate < endDate && (end === null || end > startDate)
}

/**
 * The years an Admin can step through, oldest first: every set-up year, those a committee without a year had members
 * in, and always the current and next.
 */
export async function listOrganisationYears(database: Database, today: IsoDate): Promise<number[]> {
  const current = currentOrganisationYear(today)
  const rows = await database
    .selectDistinct({ year: group.organisationYear })
    .from(group)
    .where(isNotNull(group.organisationYear))
  const setUp = rows.flatMap(({ year }) => (year === null ? [] : [year]))
  const memberships = await database
    .select({
      startDate: directMembership.startDate,
      endDate: directMembership.endDate,
      archivedOn: group.archivedOn
    })
    .from(directMembership)
    .innerJoin(group, eq(group.id, directMembership.groupId))
    .where(inArray(group.type, NAMED_COMMITTEE_TYPES))
  const withMembers = memberships.flatMap(({ archivedOn, ...period }) => {
    const end = endOfMembership(archivedOn, period)
    const first = currentOrganisationYear(period.startDate)
    const last = end === null ? current : currentOrganisationYear(addDays(end, -1))
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index)
  })
  return [...new Set([...setUp, ...withMembers, current, current + 1])]
    .filter((year) => year <= current + 1)
    .sort((a, b) => a - b)
}

export async function isYearSetUp(database: Database, year: number) {
  const [row] = await database.select({ id: group.id }).from(group).where(eq(group.organisationYear, year)).limit(1)
  return row !== undefined
}
