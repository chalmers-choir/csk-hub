import { isNull, sql } from "drizzle-orm"
import { userSignIn } from "@/core/db/schema/user-sign-in"
import { DEMO_ACCOUNTS } from "./accounts"
import { SEED_USERS, type SeedDatabase } from "./data"

export async function seedSignInHistory(database: SeedDatabase, now = new Date()) {
  const hour = 60 * 60 * 1000
  const hoursAgo = [1, 3, 12, 24, 48, 72, 168, 720] as const
  const rows = [...DEMO_ACCOUNTS, ...SEED_USERS].flatMap(({ id }, index) => {
    const slot = index % 10
    if (slot === 9) return []
    const age = hoursAgo[slot]
    return [{ userId: id, lastSignedInAt: age === undefined ? null : new Date(now.getTime() - age * hour) }]
  })
  // The demo history must never replace a real sign-in recorded since the last seed.
  await database
    .insert(userSignIn)
    .values(rows)
    .onConflictDoUpdate({
      target: userSignIn.userId,
      set: { lastSignedInAt: sql`excluded.last_signed_in_at` },
      setWhere: isNull(userSignIn.lastSignedInAt)
    })
}
