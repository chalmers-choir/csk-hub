#!/usr/bin/env bun
import { hashPassword } from "better-auth/crypto"
import { inArray } from "drizzle-orm"
import type { Db } from "@/core/db/client"
import { account, user } from "@/core/db/schema/auth"
import { memberDetails } from "@/core/db/schema/member-details"
import { SEED_PASSWORD, SEED_USERS, type SeedDatabase, type SeedUser } from "./data"
import { runSeed } from "./run"

/**
 * Reruns are additive; existing accounts and credentials are never reset. Uses Better Auth's password
 * format directly, without sending invites or loading app modules. Without a password, the users
 * can't sign in.
 */
export async function seedUsers(
  database: SeedDatabase,
  users: readonly SeedUser[] = SEED_USERS,
  password: string | null = SEED_PASSWORD,
  signInIds?: ReadonlySet<string>
) {
  return database.transaction(async (tx) => {
    const existing = await tx
      .select({ id: user.id })
      .from(user)
      .where(
        inArray(
          user.id,
          users.map(({ id }) => id)
        )
      )
    const missing = users.filter(({ id }) => !existing.some((row) => row.id === id))
    if (missing.length === 0) return { created: 0 }
    const hash = password === null ? null : await hashPassword(password)
    for (const singer of missing) {
      await tx.insert(user).values({
        id: singer.id,
        name: singer.name,
        email: singer.email,
        username: singer.username,
        displayUsername: singer.username,
        role: singer.role,
        emailVerified: true,
        createdAt: new Date(`${singer.joined}T12:00:00Z`)
      })
      await tx.insert(memberDetails).values({ userId: singer.id, joinedAt: singer.joined })
      if (!hash || (signInIds && !signInIds.has(singer.id))) continue
      await tx.insert(account).values({
        id: `${singer.id}-credential`,
        accountId: singer.id,
        providerId: "credential",
        userId: singer.id,
        password: hash
      })
    }
    return { created: missing.length }
  })
}

/** Seeds and says what was added. */
export async function runSeedUsers(database: Db) {
  const { created } = await seedUsers(database)
  console.log(`Created ${created} of 100 example users. Login: singer-001@example.com … singer-100@example.com.`)
  console.log(`The first three are Admins. Password: ${SEED_PASSWORD}`)
}

if (import.meta.main) await runSeed("seed-users", runSeedUsers)
