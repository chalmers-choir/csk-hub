import { type IsoDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, organisationYearPeriod } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { associationMembership } from "@/core/db/schema/association-membership"
import { DEMO_ACCOUNTS } from "./accounts"
import { FORMER_MEMBERS, PASSIVE_MEMBERS, SEED_USERS, type SeedDatabase, type SeedUser } from "./data"

type Change = { status: AssociationStatus; from: IsoDate }

/**
 * Gives everyone a membership status since they joined. Someone who already has one keeps it, so reruns
 * preserve edits and an older demo database catches up.
 */
export async function seedAssociation(database: SeedDatabase, today = stockholmToday()) {
  const classified = new Set(
    (await database.select({ userId: associationMembership.userId }).from(associationMembership)).map(
      ({ userId }) => userId
    )
  )
  const missing = [...SEED_USERS, ...DEMO_ACCOUNTS, ...FORMER_MEMBERS].filter(({ id }) => !classified.has(id))
  const periods = missing.flatMap((member) => periodsOf(member, changesOf(member, currentOrganisationYear(today))))
  if (periods.length > 0) await database.insert(associationMembership).values(periods)
  return { classified: missing.length }
}

/** What has happened since they joined as Active. */
function changesOf({ id }: SeedUser, year: number): Change[] {
  const thisYear = organisationYearPeriod(year).startDate
  if (FORMER_MEMBERS.some((member) => member.id === id)) return [{ status: "former", from: thisYear }]
  switch (id) {
    case PASSIVE_MEMBERS.sinceThisYear:
      return [{ status: "passive", from: thisYear }]
    case PASSIVE_MEMBERS.forTwoYears:
      return [{ status: "passive", from: organisationYearPeriod(year - 2).startDate }]
    case PASSIVE_MEMBERS.returned:
      return [
        { status: "passive", from: `${year}-01-01` },
        { status: "active", from: thisYear }
      ]
    default:
      return []
  }
}

/** Each status lasts until the next one begins. */
function periodsOf({ id, joined }: SeedUser, changes: Change[]) {
  const all: Change[] = [{ status: "active", from: joined }, ...changes]
  return all.map(({ status, from }, index) => ({
    userId: id,
    status,
    startDate: from,
    endDate: all[index + 1]?.from ?? null
  }))
}
