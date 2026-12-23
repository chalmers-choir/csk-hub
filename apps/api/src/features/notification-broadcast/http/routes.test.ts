import { afterAll, expect, test } from "bun:test"
import { registerPushSubscription } from "@csk-hub/api-client"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"

const env = getEnv()

const database = await createTestDatabase()

describeWithDatabase("Admin broadcasts over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)
  const path = "/api/v1/broadcasts"

  test("denies search and sending to ordinary Users and signed-out callers before validation", async () => {
    const { cookie } = await h.signedIn()
    for (const [credentials, status] of [
      [cookie, 403],
      [undefined, 401]
    ] as const) {
      expect((await h.request(path, { cookie: credentials, body: {} })).status).toBe(status)
      expect((await h.request(`${path}/recipients`, { cookie: credentials })).status).toBe(status)
    }
    expect(h.delivery.scheduled).toBe(0)
  })

  test("finds active subscribers and excludes a deactivated subscriber", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const subscriber = await h.signedIn({ name: "Broadcast Petra" })
    await h.createMember({ name: "Broadcast Pia" })
    const registration = await registerPushSubscription({
      client: h.client(subscriber.cookie),
      body: {
        endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
        keys: {
          p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg"
        }
      }
    })
    expect(registration.response?.ok).toBe(true)
    const search = () => h.request(`${path}/recipients?search=Broadcast`, { cookie })
    expect(await (await search()).json()).toEqual({ users: [subscriber.member], requiresPush: true })
    await h.setAccount(subscriber.member.id, { banned: true })
    expect(await (await search()).json()).toEqual({ users: [], requiresPush: true })
    await h.setAccount(subscriber.member.id, { banned: false })
    expect(await (await search()).json()).toEqual({ users: [subscriber.member], requiresPush: true })
    await h.setAccount(subscriber.member.id, { banned: true })
  })

  test("rejects empty messages and selections and reports an unreachable broadcast", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    for (const [body, code] of [
      [{ message: "   " }, "MESSAGE_REQUIRED"],
      [{ message: "Announcements", userIds: [] }, "USER_REQUIRED"]
    ] as const) {
      const response = await h.request(path, { cookie, body })
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ code })
    }
    const response = await h.request(path, { cookie, body: { message: "Rehearsal moved" } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: false, error: "noActiveSubscriptions" })
    expect(h.delivery.scheduled).toBe(0)
  })

  test("reports when the selected Users have no active push subscriptions", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const selected = await h.createMember()
    const response = await h.request(path, { cookie, body: { message: "Rehearsal moved", userIds: [selected.id] } })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: false, error: "noActiveSubscriptions" })
    expect(h.delivery.scheduled).toBe(0)
  })

  test("queues the trimmed message only for selected Users with active accounts", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const selected = await h.createMember()
    const deactivated = await h.createMember({ name: "Deactivated broadcast recipient" })
    await h.setAccount(deactivated.id, { banned: true })
    const message = `Rehearsal moved ${"to the big hall ".repeat(40)}`.trim()
    const redisUrl = env.REDIS_URL
    // In-app delivery queues an outbox row with the message; the harness only records the wake-up.
    env.REDIS_URL = "redis://localhost:6379"
    try {
      const recipients = await h.request(`${path}/recipients?search=Deactivated%20broadcast%20recipient`, { cookie })
      expect(await recipients.json()).toEqual({ users: [], requiresPush: false })
      const response = await h.request(path, {
        cookie,
        body: { message: `  ${message}\n`, userIds: [selected.id, deactivated.id] }
      })

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ success: true, delivery: "queued", queued: 1 })
      const queued = await t.db.select().from(activityDelivery).where(eq(activityDelivery.userId, selected.id))
      expect(queued.map((row) => row.body)).toEqual([message])
      expect(await t.db.select().from(activityDelivery).where(eq(activityDelivery.userId, deactivated.id))).toEqual([])
    } finally {
      env.REDIS_URL = redisUrl
    }
  })
})
