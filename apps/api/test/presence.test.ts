import { afterAll, expect, test } from "bun:test"
import { onlineMembers, renewPresence } from "@csk-hub/api-client"
import { createApiHarness } from "@test/api"
import { createTestDatabase, skipWithout } from "@test/database"
import { connectTestRedis } from "@test/redis"
import { eq } from "drizzle-orm"
import { session, user } from "@/core/db/schema/auth"
import { presenceKey } from "@/core/realtime/presence"

const database = await createTestDatabase()
const redis = await connectTestRedis()
afterAll(async () => {
  redis?.destroy()
  await database?.drop()
})

if (!redis) skipWithout("Redis")
if (database && redis) {
  const hub = createApiHarness(database, { override: (host) => ({ ...host, commandBroker: async () => redis }) })
  test("visible tabs renew the same session while sign-out and expiry affect only one device", async () => {
    const { member, cookie } = await hub.signedIn()
    const client = hub.client(cookie)
    const viewer = hub.client((await hub.signedIn()).cookie)
    const lookup = async () =>
      (await onlineMembers({ client: viewer, body: { userIds: [member.id, "missing"] } })).data?.userIds
    expect(await lookup()).toEqual([])
    await renewPresence({ client })
    await renewPresence({ client })
    expect(await lookup()).toEqual([member.id])
    const second = await hub.signIn(member)
    await renewPresence({ client: hub.client(second.cookie) })
    expect(await lookup()).toEqual([member.id])
    await hub.request("/api/auth/sign-out", { body: {}, cookie })
    expect((await renewPresence({ client })).response?.status).toBe(401)
    expect(await lookup()).toEqual([member.id])
    const [remaining] = await hub.db.select().from(session).where(eq(session.userId, member.id))
    if (!remaining) throw new Error("Expected the other device to remain signed in")
    const key = presenceKey(remaining.id)
    expect(await redis.ttl(key)).toBeWithin(1, 91)
    await redis.expire(key, 0)
    expect(await lookup()).toEqual([])
    await renewPresence({ client: hub.client(second.cookie) })
    await hub.db.update(user).set({ banned: true }).where(eq(user.id, member.id))
    expect(await lookup()).toEqual([])
    expect((await renewPresence({ client: hub.client(second.cookie) })).response?.status).toBe(401)
    expect(
      (await onlineMembers({ client: viewer, body: { userIds: Array(101).fill(member.id) } })).response?.status
    ).toBe(400)
  })

  test("an impersonation cannot report or query presence", async () => {
    const admin = await hub.createMember({ role: "admin" })
    const { member, cookie } = await hub.signedIn()
    await hub.db.update(session).set({ impersonatedBy: admin.id }).where(eq(session.userId, member.id))
    const client = hub.client(cookie)
    expect((await renewPresence({ client })).response?.status).toBe(401)
    expect((await onlineMembers({ client, body: { userIds: [member.id] } })).response?.status).toBe(401)
  })

  test("broker failure hides indicators", async () => {
    const offline = createApiHarness(database, {
      override: (host) => ({
        ...host,
        commandBroker: async () => {
          throw new Error("offline")
        }
      })
    })
    const { member, cookie } = await offline.signedIn()
    const client = offline.client(cookie)
    expect((await renewPresence({ client })).response?.status).toBe(204)
    expect((await onlineMembers({ client, body: { userIds: [member.id] } })).data?.userIds).toEqual([])
  })
}
