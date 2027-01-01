import type { ClaimGroupId } from "@csk-hub/shared/core/auth/oauth/catalogue"
import { ADMIN_ROLE } from "@csk-hub/shared/shared/roles"
import { and, eq, inArray, isNull, or, type SQLWrapper, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { currentKonsertmastare } from "./bookie-access"
import { currentSexmasteri } from "./klokkylen-access"
import { currentWebmasteri } from "./website-access"

/** The role a User has in another CSK application. Active Admins always have it. */
type AccessRule = {
  role: string
  /** Queries for the IDs of the other Users who have it. */
  alsoHeldBy?: (database: Database) => SQLWrapper[]
}

const accessRules: Record<ClaimGroupId, AccessRule> = {
  "website-access": { role: "admin", alsoHeldBy: currentWebmasteri },
  "bookie-access": { role: "organizer", alsoHeldBy: currentKonsertmastare },
  "klokkylen-access": { role: "klokkyl_admin", alsoHeldBy: currentSexmasteri },
  "utantill-access": { role: "utantill-admin" }
}

function qualifies(database: Database, { alsoHeldBy }: AccessRule) {
  const isActive = or(eq(user.banned, false), isNull(user.banned))
  const isAdmin = sql`${ADMIN_ROLE} = any(string_to_array(replace(${user.role}, ' ', ''), ','))`
  const others = alsoHeldBy?.(database).map((userIds) => inArray(user.id, userIds)) ?? []
  return and(isActive, or(isAdmin, ...others))
}

/** The roles a claim group releases for a User at sign-in. Empty when the User does not qualify. */
export async function accessRolesOf(database: Database, claimGroup: ClaimGroupId, userId: string): Promise<string[]> {
  const rule = accessRules[claimGroup]
  const [holder] = await database
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), qualifies(database, rule)))
  return holder ? [rule.role] : []
}

/** Everyone the claim group releases roles for now, by the same rule as sign-in. */
export async function listAccessHolders(database: Database, claimGroup: ClaimGroupId) {
  const rule = accessRules[claimGroup]
  const holders = await database
    .select({ userId: user.id })
    .from(user)
    .where(qualifies(database, rule))
    .orderBy(user.id)
  return holders.map(({ userId }) => ({ userId, roles: [rule.role] }))
}
