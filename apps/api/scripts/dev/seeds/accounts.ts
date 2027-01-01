import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  type OrgStructureResult,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { and, eq } from "drizzle-orm"
import { group } from "@/core/db/schema/org-structure"
import { appointPosition } from "@/features/org-structure/appointments"
import { addDirectMembership } from "@/features/org-structure/direct-membership"
import type { SeedDatabase, SeedUser } from "./data"
import { seedUsers } from "./users"

/** One account for each level of access that Hub gives in the choir's applications. */
export const DEMO_ACCOUNTS = [
  account("admin", "Ada Admin", "admin"),
  account("webmasteriet", "Wera Webb"),
  account("konsertmastare", "Kim Konsert"),
  account("sexmasteriet", "Sixten Sexmästeri"),
  account("medlem", "Mio Medlem")
] as const

type AccountName = "admin" | "webmasteriet" | "konsertmastare" | "sexmasteriet" | "medlem"

function account(name: AccountName, displayName: string, role: SeedUser["role"] = "user"): SeedUser {
  return {
    id: accountId(name),
    email: `${name}@example.com`,
    username: name,
    name: displayName,
    role,
    joined: "2025-08-25"
  }
}

export function seedAccounts(database: SeedDatabase, password: string) {
  return seedUsers(database, DEMO_ACCOUNTS, password)
}

/**
 * Next year's access is planned as well, so the accounts keep working when the Organisational year
 * changes. A local database may already have someone else as Concert Master, who then stays.
 */
export async function giveAccountsAccess(database: SeedDatabase) {
  const today = stockholmToday()
  const current = currentOrganisationYear(today)
  for (const year of [current, current + 1]) {
    const startDate = year === current ? today : organisationYearPeriod(year).startDate
    for (const [name, type] of [
      ["webmasteriet", GroupType.WebTeam],
      ["sexmasteriet", GroupType.SocialCommittee]
    ] as const) {
      must(
        await addDirectMembership(database, { userId: accountId(name), groupId: await annual(type, year), startDate })
      )
    }
    must(
      await appointPosition(database, {
        userId: accountId("konsertmastare"),
        positionCode: PositionCode.FirstConcertMaster,
        contextGroupId: await annual(GroupType.Board, year),
        startDate
      })
    )
  }

  async function annual(type: GroupType, year: number) {
    const [found] = await database
      .select({ id: group.id })
      .from(group)
      .where(and(eq(group.type, type), eq(group.organisationYear, year)))
    if (!found) throw new Error(`No ${type} group for ${year}; run \`bun run ops org bootstrap --yes\` first.`)
    return found.id
  }
}

export function accountId(name: AccountName) {
  return `csk-seed-account-${name}`
}

function must<T>(result: OrgStructureResult<T>) {
  if (!result.success && result.error !== "position-taken")
    throw new Error(`A demo account could not get its access: ${result.error}`)
}
