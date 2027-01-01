import { addDays, type IsoDate } from "@csk-hub/shared/core/dates"
import {
  COMMITTEE_TYPES,
  currentOrganisationYear,
  GROUP_POLICIES,
  GroupType,
  organisationYearPeriod
} from "@csk-hub/shared/core/org-structure"
import type { Committee } from "@csk-hub/shared/features/org-structure/model"
import { tenureStatus, yearPhase } from "@csk-hub/shared/features/org-structure/roster"
import { and, asc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm"
import type { Database } from "@/core/db"
import { group } from "@/core/db/schema/org-structure"
import { listErasedMembers, listRosterMembers } from "./members"

/**
 * Every committee of a year with its independent members, then the ongoing Groups: continuing committees
 * and active Other Groups. A committee whose year is not set up is listed without a Group. Deactivated Users
 * are left out, except in a finished year.
 */
export async function listCommittees(database: Database, year: number, today: IsoDate): Promise<Committee[]> {
  const groups = await database
    .select()
    .from(group)
    .where(
      and(
        inArray(group.type, [...COMMITTEE_TYPES, GroupType.Other]),
        or(eq(group.organisationYear, year), and(isNull(group.organisationYear), eq(group.active, true)))
      )
    )
    .orderBy(asc(group.name))
  const finished = yearPhase(year, today) === "ended"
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
    const annual = GROUP_POLICIES[type].lifetime === "annual"
    const groupId = groups.find((candidate) => candidate.type === type)?.id ?? null
    return {
      key: type,
      type,
      groupId,
      name: null,
      organisationYear: annual ? year : null,
      members: annual && finished ? everyoneIn(groupId) : currentIn(groupId),
      erased: annual ? erased.filter((member) => member.groupId === groupId).map(({ period }) => period) : []
    }
  })
  const otherGroups = groups
    .filter(({ type }) => type === GroupType.Other)
    .map(({ id, name }): Committee => ({
      key: id,
      type: GroupType.Other,
      groupId: id,
      name,
      organisationYear: null,
      members: currentIn(id),
      erased: []
    }))
  return [...committees, ...otherGroups]
}

/** The years an Admin can step through, oldest first: every set-up year, and always the current and next. */
export async function listOrganisationYears(database: Database, today: IsoDate): Promise<number[]> {
  const current = currentOrganisationYear(today)
  const rows = await database
    .selectDistinct({ year: group.organisationYear })
    .from(group)
    .where(isNotNull(group.organisationYear))
  const setUp = rows.flatMap(({ year }) => (year === null ? [] : [year]))
  return [...new Set([...setUp, current, current + 1])].filter((year) => year <= current + 1).sort((a, b) => a - b)
}

export async function isYearSetUp(database: Database, year: number) {
  const [row] = await database.select({ id: group.id }).from(group).where(eq(group.organisationYear, year)).limit(1)
  return row !== undefined
}
