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
import { FORMER_MEMBERS, type SeedDatabase, type SeedUser } from "./data"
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
    // Before every committee in `seedArchivedCommittees`.
    joined: "2019-08-25"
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
        await addDirectMembership(database, {
          userId: accountId(name),
          groupId: await annualGroup(database, type, year),
          startDate
        })
      )
    }
    must(
      await appointPosition(database, {
        userId: accountId("konsertmastare"),
        positionCode: PositionCode.FirstConcertMaster,
        contextGroupId: await annualGroup(database, GroupType.Board, year),
        startDate
      })
    )
  }
}

/** Last year's committees, so that the accounts without admin access are pateter of something. */
export async function giveAccountsTheirHistory(database: SeedDatabase) {
  const lastYear = currentOrganisationYear(stockholmToday()) - 1
  const { startDate, endDate } = organisationYearPeriod(lastYear)
  for (const [name, type] of [
    ["medlem", GroupType.SocialCommittee],
    ["medlem", GroupType.TourCommittee],
    ["sexmasteriet", GroupType.SocialCommittee],
    ["sexmasteriet", GroupType.ConcertCommittee],
    ["konsertmastare", GroupType.GigCommittee]
  ] as const) {
    const { joined } = DEMO_ACCOUNTS.find(({ id }) => id === accountId(name)) as SeedUser
    if (joined >= endDate) continue
    must(
      await addDirectMembership(database, {
        userId: accountId(name),
        groupId: await annualGroup(database, type, lastYear),
        startDate: joined > startDate ? joined : startDate
      })
    )
  }
}

/**
 * Committees without a yearly renewal that are over, with the accounts and a Former member as their pateter. No new
 * book committee has been appointed since.
 */
export async function seedArchivedCommittees(database: SeedDatabase) {
  const [, former] = FORMER_MEMBERS
  for (const { type, name, from, until, members } of [
    {
      type: GroupType.MemorisationCommittee,
      name: "Utantillkommittén 2025",
      from: "2022-09-01",
      until: "2025-06-01",
      members: ["medlem", "sexmasteriet"]
    },
    {
      type: GroupType.GreenBookCommittee,
      name: "Gröna boken-kommittén 2024",
      from: "2021-09-01",
      until: "2024-06-01",
      members: ["medlem", "konsertmastare"]
    },
    {
      type: GroupType.BlackBookCommittee,
      name: "Svarta boken-kommittén 2022",
      from: "2020-09-01",
      until: "2022-06-01",
      members: ["sexmasteriet"]
    },
    {
      type: GroupType.AnniversaryCommittee,
      name: "Jubileumskommittén 155 år",
      from: "2022-01-15",
      until: "2023-12-01",
      members: ["medlem", "webmasteriet"]
    }
  ] as const) {
    const [archived] = await database
      .insert(group)
      .values({ type, name, active: false, archivedOn: until })
      .returning({ id: group.id })
    if (!archived) throw new Error("The archived committee was not created.")

    const people = [former, ...DEMO_ACCOUNTS.filter(({ id }) => members.some((member) => id === accountId(member)))]
    for (const { id, joined } of people) {
      if (joined >= until) continue
      must(
        await addDirectMembership(database, {
          userId: id,
          groupId: archived.id,
          startDate: joined > from ? joined : from,
          endDate: until
        })
      )
    }
  }
}

async function annualGroup(database: SeedDatabase, type: GroupType, year: number) {
  const [found] = await database
    .select({ id: group.id })
    .from(group)
    .where(and(eq(group.type, type), eq(group.organisationYear, year)))
  if (!found) throw new Error(`No ${type} group for ${year}; run \`bun run ops org bootstrap --yes\` first.`)
  return found.id
}

export function accountId(name: AccountName) {
  return `csk-seed-account-${name}`
}

function must<T>(result: OrgStructureResult<T>) {
  if (!result.success && result.error !== "position-taken")
    throw new Error(`A demo account could not get its access: ${result.error}`)
}
