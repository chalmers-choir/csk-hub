#!/usr/bin/env bun
import { notLike } from "drizzle-orm"
import type { Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"
import { seedBookieServiceClient } from "./bookie-service-client"
import type { SeedServiceClient } from "./service-client"
import {
  DEMO_ACCOUNTS,
  giveAccountsAccess,
  giveAccountsTheirHistory,
  seedAccounts,
  seedArchivedCommittees
} from "./accounts"
import { seedAssociation } from "./association"
import { FORMER_MEMBERS, ROLE_DEMO_LOGIN_IDS, SEED_PASSWORD, SEED_USERS, type SeedDatabase } from "./data"
import { seedEvents } from "./events"
import { seedDiscussions } from "./discussions"
import { readOlderPosts, seedGroupPosts } from "./group-posts"
import { seedGroups } from "./groups"
import { seedMessages } from "./messages"
import { giveFormerMembersTheirHistory, seedOrganisation } from "./organisation"
import { seedPosts } from "./posts"
import { type OpsServiceClient, seedApiResourcesAndOpsClient } from "./ops-service-client"
import { type PortfolioServiceClients, seedPortfolioServiceClients } from "./portfolio-service-clients"
import { runSeed } from "./run"
import { type parseSignInClients, seedSignInClients } from "./sign-in-clients"
import { seedUsers } from "./users"
import { seedSignInHistory } from "./sign-in-history"
import { seedDemoPreferencesAndLog } from "./preferences-and-log"

type SharedDemo = {
  password: string
  signInClients: ReturnType<typeof parseSignInClients>
  opsServiceClient?: OpsServiceClient
  bookieServiceClient?: SeedServiceClient
  portfolioServiceClients?: PortfolioServiceClients
}

/**
 * One transaction: any fixture conflict rolls back the whole demo. In a shared deployment, only the
 * demo logins can sign in, with its own password, and a database that anyone else uses is refused.
 */
export async function seedDemo(database: SeedDatabase, shared?: SharedDemo) {
  return database.transaction(async (tx) => {
    if (shared) {
      await refuseRealPeople(tx)
      const credentials = [
        ...shared.signInClients.map(({ clientId, secret }) => ({ clientId, clientSecret: secret })),
        ...[shared.opsServiceClient, shared.bookieServiceClient].filter((client) => client !== undefined),
        ...Object.values(shared.portfolioServiceClients ?? {}).filter((client) => client !== undefined)
      ]
      if (
        new Set(credentials.map(({ clientId }) => clientId)).size !== credentials.length ||
        new Set(credentials.map(({ clientSecret }) => clientSecret)).size !== credentials.length
      )
        throw Error(
          "Demo Login and Service Clients must use distinct credentials; conflicts with an existing client are not allowed."
        )
    }
    const org = await bootstrapOrgStructure(tx)
    const password = shared?.password ?? SEED_PASSWORD
    const signInIds = shared ? ROLE_DEMO_LOGIN_IDS : undefined
    const users = await seedUsers(tx, SEED_USERS, password, signInIds)
    const accounts = await seedAccounts(tx, password)
    const formerMembers = await seedUsers(tx, FORMER_MEMBERS, password, signInIds)
    if (formerMembers.created > 0) await giveFormerMembersTheirHistory(tx)
    await seedSignInHistory(tx)
    const association = await seedAssociation(tx)
    const groups = await seedGroups(tx)
    if (accounts.created > 0) await giveAccountsAccess(tx)
    const organisation = await seedOrganisation(tx)
    // After the earlier years have been set up.
    if (accounts.created > 0) {
      await giveAccountsTheirHistory(tx)
      await seedArchivedCommittees(tx)
    }
    if (accounts.created === DEMO_ACCOUNTS.length) await seedDemoPreferencesAndLog(tx)
    const posts = await seedPosts(tx)
    const events = await seedEvents(tx)
    const groupPosts = await seedGroupPosts(tx)
    if (accounts.created === DEMO_ACCOUNTS.length) await seedDiscussions(tx, events.created)
    if (accounts.created > 0) await readOlderPosts(tx)
    const clients = await seedSignInClients(tx, shared?.signInClients ?? [])
    const website = shared?.signInClients.find((client) => client.settings.claimGroup === "website-access")
    const bookie = await seedBookieServiceClient(tx, shared?.bookieServiceClient, website?.origin)
    const ops = shared
      ? await seedApiResourcesAndOpsClient(tx, shared.opsServiceClient, website?.origin)
      : { created: 0 }
    const portfolio = await seedPortfolioServiceClients(tx, shared?.portfolioServiceClients)
    return {
      org,
      users,
      accounts,
      formerMembers,
      association,
      groups,
      organisation,
      posts: { created: posts.created + groupPosts.created },
      events,
      conversations: await seedMessages(tx),
      clients: { created: clients.created + ops.created + bookie.created + portfolio.created }
    }
  })
}

/** Every demo person's id starts with `csk-seed-`. Better Auth gives everyone else a random one. */
async function refuseRealPeople(database: SeedDatabase) {
  const [person] = await database.select({ id: user.id }).from(user).where(notLike(user.id, "csk-seed-%")).limit(1)
  if (person) throw new Error("This database has people who aren't demo people. Nothing was added.")
}

/** Seeds and says what was added. */
export async function runSeedDemo(database: Db) {
  const result = await seedDemo(database)
  console.log(
    `${result.org.created ? "Added missing org defaults. " : ""}Created ${result.users.created + result.accounts.created + result.formerMembers.created} users, ${result.groups.created.length} groups, ${result.posts.created} Posts, ${result.events.created.length} Events and ${result.conversations.created} Conversations; placed ${result.groups.placed} singers and gave out ${result.organisation.added} Positions and committee places.`
  )
  console.log(
    `Login: ${DEMO_ACCOUNTS.map(({ email }) => email).join(", ")}, or singer-001@example.com … singer-100@example.com. Use the local demo credentials from the development guide.`
  )
  console.log(`${FORMER_MEMBERS[1].email} has left CSK and can still sign in.`)
}

if (import.meta.main) await runSeed("seed-demo", runSeedDemo)
