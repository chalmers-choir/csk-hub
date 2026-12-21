#!/usr/bin/env bun
import type { Db } from "@/core/db/client"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"
import { SEED_PASSWORD, type SeedDatabase } from "./data"
import { seedEvents } from "./events"
import { seedGroups } from "./groups"
import { seedPosts } from "./posts"
import { runSeed } from "./run"
import { seedUsers } from "./users"

/** One transaction: any fixture conflict rolls back the whole demo. */
export async function seedDemo(database: SeedDatabase) {
  return database.transaction(async (tx) => {
    const org = await bootstrapOrgStructure(tx)
    return {
      org,
      users: await seedUsers(tx),
      groups: await seedGroups(tx),
      posts: await seedPosts(tx),
      events: await seedEvents(tx)
    }
  })
}

/** Seeds and says what was added. */
export async function runSeedDemo(database: Db) {
  const result = await seedDemo(database)
  console.log(
    `${result.org.created ? "Added missing org defaults. " : ""}Created ${result.users.created} users, ${result.groups.created.length} groups, ${result.posts.created} Posts and ${result.events.created.length} Events; placed ${result.groups.placed} singers.`
  )
  console.log(
    `Login: singer-001@example.com … singer-100@example.com. Password: ${SEED_PASSWORD}. First three: Admins.`
  )
}

if (import.meta.main) await runSeed("seed-demo", runSeedDemo)
