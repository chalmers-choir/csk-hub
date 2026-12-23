import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { verifyPassword } from "better-auth/crypto"
import { eq } from "drizzle-orm"
import { fakeRemoteUrl, runCli } from "@/cli/test-support"
import { account, user } from "@/core/db/schema/auth"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"
import { post } from "@/core/db/schema/posts"
import { voiceCapability } from "@/core/db/schema/voice"
import { createTestDatabase } from "../../../test/database"
import { SEED_PASSWORD, SEED_USERS } from "./data"
import { seedDemo } from "./demo"

const database = await createTestDatabase()

describe.skipIf(!database)("complete local demo seed", () => {
  if (!database) return
  const { db, drop, url } = database
  afterAll(drop)
  beforeAll(async () => {
    const result = await seedDemo(db)
    expect(result.org.created).toBe(true)
    expect(result.users.created).toBe(100)
    expect(result.accounts.created).toBe(5)
    expect(result.groups.placed).toBe(105)
    expect(result.posts.created).toBe(24)
    expect(result.events.created.length).toBeGreaterThan(0)
  }, 30_000)

  test("creates 100 singers and five demo accounts, all verified and with the seed password", async () => {
    const users = await db.select().from(user)
    const accounts = await db.select().from(account)
    expect(users).toHaveLength(105)
    expect(new Set(users.map(({ name }) => name)).size).toBe(105)
    expect(users.every(({ emailVerified, username }) => emailVerified && username)).toBe(true)
    expect(users.filter(({ role }) => role === "admin")).toHaveLength(4)
    expect(accounts).toHaveLength(105)
    const credential = accounts.find(({ userId }) => userId === SEED_USERS[0]?.id)
    expect(credential).toMatchObject({ providerId: "credential", accountId: SEED_USERS[0]?.id })
    expect(await verifyPassword({ hash: credential?.password as string, password: SEED_PASSWORD })).toBe(true)
  })

  test("balances 105 members across three Choirs and twelve Sections with correct division assignments", async () => {
    const groups = await db.select().from(group)
    const memberships = await db.select().from(directMembership)
    const current = memberships.filter(({ endDate }) => !endDate)
    const choirs = groups.filter(({ type }) => type === GroupType.Choir)
    expect(choirs.map(({ id }) => current.filter(({ groupId }) => groupId === id).length).sort()).toEqual([35, 35, 35])
    for (const choir of choirs) {
      const sections = groups.filter(({ choirId, type }) => choirId === choir.id && type === GroupType.Section)
      expect(sections).toHaveLength(4)
      const sizes = sections.map(({ id }) => current.filter(({ groupId }) => groupId === id).length)
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1)
    }
    for (const singer of SEED_USERS) {
      const placements = current.filter(({ userId }) => userId === singer.id)
      expect(
        placements.filter(({ groupId }) => groups.find(({ id }) => id === groupId)?.type === GroupType.Choir)
      ).toHaveLength(1)
      const sections = placements.filter(
        ({ groupId }) => groups.find(({ id }) => id === groupId)?.type === GroupType.Section
      )
      expect(sections).toHaveLength(1)
      expect(sections[0]?.voice).toMatch(/^[SATB][12]$/)
    }
    expect(memberships.filter(({ endDate, voice }) => endDate && voice).length).toBeGreaterThanOrEqual(15)
    const capabilities = await db.select().from(voiceCapability)
    expect(capabilities.length).toBeGreaterThan(100)
    expect(new Set(capabilities.map(({ userId }) => userId)).size).toBeLessThan(100)
  })

  test("publishes varied valid documents, then reruns without duplicates or overwriting edited fixtures", async () => {
    const posts = await db.select().from(post)
    const users = await db.select().from(user)
    expect(posts).toHaveLength(24)
    expect(new Set(posts.map(({ publishedAt }) => publishedAt?.toISOString())).size).toBe(24)
    for (const row of posts) {
      expect(postDocument.parse(JSON.stringify(row.body))).toEqual(row.body)
      expect(users.find(({ id }) => id === row.authorId)?.role).toBe("admin")
      expect(row.publishedAt?.getTime()).toBeLessThanOrEqual(Date.UTC(2026, 9, 12))
    }
    const first = posts[0] as typeof post.$inferSelect
    await db.update(post).set({ title: "Locally edited announcement" }).where(eq(post.id, first.id))
    const before = {
      memberships: await db.select().from(directMembership),
      holdings: await db.select().from(positionAppointment),
      credentials: await db.select().from(account)
    }
    expect(await seedDemo(db)).toEqual({
      org: { created: false },
      users: { created: 0 },
      accounts: { created: 0 },
      groups: { created: [], placed: 0 },
      posts: { created: 0 },
      events: { created: [] },
      clients: { created: 0 }
    })
    expect(await db.select().from(directMembership)).toEqual(before.memberships)
    expect(await db.select().from(positionAppointment)).toEqual(before.holdings)
    expect(await db.select().from(account)).toEqual(before.credentials)
    expect(await db.select().from(post).where(eq(post.id, first.id))).toMatchObject([
      { title: "Locally edited announcement" }
    ])
    expect(await db.select().from(post)).toHaveLength(24)
  })

  test("ops runs the complete demo, with today's annual groups for this year and the next", async () => {
    const repeated = await runCli(["seed-demo", "--yes"], { DATABASE_URL: url })
    expect(repeated.output).toContain("Created 0 users")
    expect(repeated.code).toBe(0)
    const years = (await db.select().from(group)).flatMap(({ organisationYear }) => organisationYear ?? [])
    expect(years).toHaveLength(18)
    expect(new Set(years).size).toBe(2)
  }, 30_000)
})

describe("seed scripts run by hand", () => {
  test.each(["demo", "users", "groups", "posts", "events"])(
    "seeds/%s.ts refuses a non-local database",
    async (seed) => {
      const refused = await runCli([], { DATABASE_URL: fakeRemoteUrl }, { entry: [`scripts/dev/seeds/${seed}.ts`] })
      expect(refused.code).toBe(1)
      expect(refused.output).toContain("local-only")
      expect(refused.output).not.toContain("hunter2")
    }
  )
})
