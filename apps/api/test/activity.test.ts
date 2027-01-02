import { mentionToken } from "@csk-hub/shared/features/references"
import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { AsyncLocalStorage } from "node:async_hooks"
import { createTestDatabase, skipWithout } from "@test/database"
import { captureLogs } from "@test/logs"
import { mentioning } from "@test/mentions"
import { connectTestRedis, testRedisUrl } from "@test/redis"
import { and, eq, inArray, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activityDelivery } from "@/core/db/schema/activity"
import { session, user } from "@/core/db/schema/auth"
import { conversation, conversationReadState, groupConversation, message } from "@/core/db/schema/messaging"
import type { NotificationDeliveryResult, PushNotification } from "@/core/notifications/types"

// Features queue activity only while REDIS_URL is set; the broker itself is passed in below.
process.env.REDIS_URL = testRedisUrl
process.env.REDIS_KEY_PREFIX = `test:activity:${crypto.randomUUID()}`
const database = await createTestDatabase()
const redis = await connectTestRedis()
if (!database || !redis) {
  redis?.destroy()
  await database?.drop()
  if (!redis) skipWithout("Redis")
} else {
  const testDatabase = database
  const fixtureUsers: string[] = []
  const fixtureConversations: string[] = []
  const identity = new AsyncLocalStorage<{ userId: string; sessionId: string }>()
  const push = mock(
    async (
      _database: Database,
      _recipient: string | string[],
      _notification: PushNotification
    ): Promise<NotificationDeliveryResult> => ({
      success: true,
      accepted: 1,
      failed: 0,
      failureCategories: {}
    })
  )
  const notifications = { ...(await import("@/core/notifications")) }
  mock.module("@/core/notifications", () => ({
    ...notifications,
    sendToUser: push,
    sendToAll: push,
    sendToUsers: push
  }))
  const env = (await import("@/core/config/env")).getEnv()
  const { PUSH_GRACE_MS, queueActivity } = await import("@/core/realtime/outbox")
  const { activityEventSchema, activityReadySchema } = await import("@csk-hub/shared/core/realtime/events")
  const { activityStreamKey, connectActivityBroker } = await import("@/core/realtime/broker")
  const { typingStreamKey } = await import("@/core/realtime/typing")
  const sending = await import("@/features/messaging/sending")
  const groups = await import("@/features/messaging/group-conversations")
  const reading = await import("@/features/messaging/read-models/conversation/read")
  const { createReadToken } = await import("@/features/messaging/read-models/conversation/read-token")
  const { createAuthorization } = await import("@/core/authz")
  const { requirePermission } = createAuthorization({
    database: testDatabase.db,
    readSession: async () => {
      const current = identity.getStore()
      return current ? { user: { id: current.userId } } : null
    }
  })
  const messaging = { database: testDatabase.db, authorize: requirePermission }
  const startDirectConversation = (input: Parameters<typeof sending.startDirectConversation>[1]) =>
    sending.startDirectConversation(messaging, input)
  const sendMessage = (input: Parameters<typeof sending.sendMessage>[1]) => sending.sendMessage(messaging, input)
  const createGroupConversation = (input: Parameters<typeof groups.createGroupConversation>[1]) =>
    groups.createGroupConversation(messaging, input)
  const leaveGroupConversation = (conversationId: string) => groups.leaveGroupConversation(messaging, conversationId)
  const markConversationRead = (conversationId: string, sequence: number, token: string) =>
    reading.markConversationRead(messaging, { conversationId, sequence, token })
  const { MAX_DELIVERY_ATTEMPTS, dispatchActivity, nextActivityDelay, pendingActivityStats, pruneActivity } =
    await import("@/core/realtime/dispatch")
  const { startActivityWorker } = await import("@/core/realtime/worker")
  const { activityPolicy } = await import("@/api/activity-policy")
  const connectBroker = () => connectActivityBroker(testRedisUrl)
  /** What the host gives outbox delivery: this database, the application's policy and local Redis. */
  const outbox = { database: testDatabase.db, policy: activityPolicy, connectBroker }
  // Streams and acknowledgements go through the real API, signed in through Better Auth.
  const { createApiHarness, testOrigin } = await import("@test/api")
  const harness = createApiHarness(testDatabase, { override: (host) => ({ ...host, connectBroker }) })
  const broadcast = { database: testDatabase.db, scheduleDelivery: () => {} }
  const { notifyUsers, searchNotificationRecipients } = await import("@/features/notification-broadcast/service")
  const { createPost, saveDraft, unpublishPost } = await import("@/features/posts/lifecycle")
  const { getUnreadState, markPostRead } = await import("@/features/posts/unread/service")

  afterAll(async () => {
    for await (const keys of redis.scanIterator({ MATCH: `${env.REDIS_KEY_PREFIX}:*`, COUNT: 100 })) {
      if (keys.length) await redis.del(keys)
    }
    redis.destroy()
    await testDatabase.drop()
  })

  beforeEach(async () => {
    if (fixtureConversations.length)
      await testDatabase.db.delete(conversation).where(inArray(conversation.id, fixtureConversations))
    if (fixtureUsers.length) await testDatabase.db.delete(user).where(inArray(user.id, fixtureUsers))
    fixtureUsers.length = 0
    fixtureConversations.length = 0
    push.mockReset().mockResolvedValue({ success: true, accepted: 1, failed: 0, failureCategories: {} })
  })

  async function singer(options?: Parameters<typeof harness.createMember>[0]) {
    const member = await harness.createMember(options)
    fixtureUsers.push(member.id)
    const { cookie } = await harness.signIn(member)
    const [current] = await testDatabase.db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.userId, member.id))
    if (!current) throw new Error("Expected a signed-in session")
    return { userId: member.id, sessionId: current.id, cookie }
  }

  async function direct() {
    const sender = await singer()
    const recipient = await singer()
    const idempotencyKey = crypto.randomUUID()
    const sent = await identity.run(sender, () =>
      startDirectConversation({
        recipientId: recipient.userId,
        text: "Private Message",
        idempotencyKey
      })
    )
    fixtureConversations.push(sent.conversationId)
    return { sender, recipient, sent, idempotencyKey }
  }

  async function messageDelivery(userId: string) {
    const [row] = await testDatabase.db
      .select()
      .from(activityDelivery)
      .where(and(eq(activityDelivery.userId, userId), sql`${activityDelivery.change}->>'kind' = 'message.created'`))
    if (!row) throw new Error("Expected a Message delivery")
    return row
  }

  test("a mention replaces the Message's notification, and is stored only in the encrypted text", async () => {
    const { sender, recipient, sent } = await direct()
    await testDatabase.db.delete(activityDelivery)
    const token = mentionToken(recipient.userId)
    const input = {
      conversationId: sent.conversationId,
      text: `${token} ${token}`,
      idempotencyKey: crypto.randomUUID()
    }
    await identity.run(sender, () => sendMessage(input))
    await identity.run(sender, () => sendMessage(input))

    const rows = await testDatabase.db.select().from(activityDelivery)
    expect(rows.filter(({ userId }) => userId === recipient.userId)).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain(token)
    expect(rows.map(({ body }) => body)).toEqual([null, null])
    const { body, change } = await activityPolicy.withContent(testDatabase.db, await messageDelivery(recipient.userId))
    expect(body).toEndWith(" nämnde dig")
    expect(change.toast?.description).toBe(body ?? undefined)
  })

  test("a notification shows names and words where the Message holds IDs", async () => {
    const { sender, recipient, sent } = await direct()
    await testDatabase.db.delete(activityDelivery)
    const eventLink = `${env.APP_ORIGIN}/events/${crypto.randomUUID()}`
    const text = `@[todo] ask ${mentionToken(sender.userId)} about ${eventLink}, or ${mentionToken(crypto.randomUUID())}`
    await identity.run(sender, () =>
      sendMessage({ conversationId: sent.conversationId, text, idempotencyKey: crypto.randomUUID() })
    )

    const [author] = await testDatabase.db.select().from(user).where(eq(user.id, sender.userId))
    const { body } = await activityPolicy.withContent(testDatabase.db, await messageDelivery(recipient.userId))
    expect(body).toBe(`@[todo] ask @${author?.name} about [Evenemang], or Okänd medlem`)
  })

  test("a Message can mention another member without delivering outside the Conversation", async () => {
    const { sender, recipient, sent } = await direct()
    const outsider = await singer()
    await testDatabase.db.update(user).set({ username: "other-member" }).where(eq(user.id, outsider.userId))
    await testDatabase.db.delete(activityDelivery)
    const text = `Ask ${mentionToken(outsider.userId)}`
    const send = () => sendMessage({ conversationId: sent.conversationId, text, idempotencyKey: crypto.randomUUID() })
    const result = await identity.run(sender, send)
    const rows = await testDatabase.db.select().from(activityDelivery)
    expect(rows.every(({ userId }) => userId !== outsider.userId)).toBe(true)
    const { body } = await activityPolicy.withContent(testDatabase.db, await messageDelivery(recipient.userId))
    expect(body).toBe("Ask @other-member")
    const [stored] = await testDatabase.db.select().from(message).where(eq(message.id, result.id))
    expect(stored.text).not.toContain(outsider.userId)
    expect(stored.text).not.toContain("other-member")
    const { getConversationPage } = await import("@/features/messaging/read-models/conversation/query")
    await expect(
      identity.run(outsider, () => getConversationPage(messaging, { conversationId: sent.conversationId }))
    ).rejects.toMatchObject({ kind: "conversation-view-forbidden" })
  })

  async function makePushDue() {
    await testDatabase.db
      .update(activityDelivery)
      .set({ pushAfter: new Date(0) })
      .where(sql`${activityDelivery.pushAfter} IS NOT NULL`)
  }

  function acknowledge(current: Awaited<ReturnType<typeof singer>>, id: string, origin?: string | null) {
    return harness.request("/api/realtime/ack", { method: "POST", cookie: current.cookie, body: { id }, origin })
  }

  function openStream(cookie: string | undefined, headers: Record<string, string> = {}, signal?: AbortSignal) {
    return harness.api.request(`${testOrigin}/api/realtime/events`, {
      signal,
      headers: { ...(cookie ? { cookie } : {}), ...headers }
    })
  }

  async function streamAs(current: Awaited<ReturnType<typeof singer>>, cursor?: string) {
    const controller = new AbortController()
    const response = await openStream(current.cookie, cursor ? { "last-event-id": cursor } : {}, controller.signal)
    expect(response.status).toBe(200)
    if (!response.body) throw new Error("Expected an SSE response body")
    const reader = response.body.getReader()
    const read = async () => {
      const next = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error("Stream did not deliver")), 3_000)
          timer.unref()
        })
      ])
      return new TextDecoder().decode(next.value)
    }
    return { read, close: () => controller.abort() }
  }

  /** Runs `use` with a supervised worker, as the API process runs one, and always stops it. */
  async function withWorker(
    use: (worker: ReturnType<typeof startActivityWorker>) => Promise<unknown>,
    options?: Parameters<typeof startActivityWorker>[1]
  ) {
    const worker = startActivityWorker(outbox, options)
    try {
      await use(worker)
    } finally {
      await worker.stop()
    }
  }

  /** One SSE frame's fields, with `data` parsed as JSON. */
  function parseFrame(text: string) {
    const fields = Object.fromEntries(
      text
        .trim()
        .split("\n")
        .filter((line) => !line.startsWith(":"))
        .map((line) => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()])
    )
    return { id: fields.id, event: fields.event, data: fields.data ? JSON.parse(fields.data) : undefined }
  }

  async function storedDelivery(id: string) {
    const [delivery] = await testDatabase.db.select().from(activityDelivery).where(eq(activityDelivery.id, id))
    if (!delivery) throw new Error("Expected a stored delivery")
    return delivery
  }

  async function enqueue(userId: string) {
    const [delivery] = await testDatabase.db
      .insert(activityDelivery)
      .values({ userId, change: { kind: "unread.changed" } })
      .returning({ id: activityDelivery.id })
    if (!delivery) throw new Error("Expected an enqueued delivery")
    return delivery.id
  }

  async function waitUntil(check: () => Promise<boolean>, timeoutMs = 2_000) {
    const deadline = Date.now() + timeoutMs
    while (!(await check())) {
      if (Date.now() > deadline) throw new Error("Delivery did not progress before the deadline")
      await Bun.sleep(10)
    }
  }

  describe("real-time activity", () => {
    test("typing is throttled, expires, never replays and rechecks participation", async () => {
      const { sender, recipient, sent } = await direct()
      const key = typingStreamKey(recipient.userId)
      const broker = await connectBroker()
      try {
        const signal = () =>
          identity.run(sender, () => sending.signalTyping(messaging, sent.conversationId, async () => broker))
        await signal()
        await signal()
        expect(await redis.xLen(key)).toBe(1)
        expect(await redis.pTTL(key)).toBeGreaterThan(0)
        expect(await redis.pTTL(key)).toBeLessThanOrEqual(6000)
        expect(await redis.exists(activityStreamKey(recipient.userId))).toBe(0)
        expect(await testDatabase.db.select().from(activityDelivery)).toHaveLength(2)
        const stream = await streamAs(recipient, "0-0")
        try {
          expect(parseFrame(await stream.read()).event).toBe("ready")
          const active = { conversationId: sent.conversationId, userId: sender.userId, expiresAt: Date.now() + 5500 }
          await redis
            .multi()
            .xAdd(key, "*", { typing: JSON.stringify({ ...active, expiresAt: 0 }) })
            .xAdd(key, "*", { typing: JSON.stringify({ ...active, conversationId: crypto.randomUUID() }) })
            .xAdd(key, "*", { typing: JSON.stringify({ ...active, userId: "outsider" }) })
            .xAdd(key, "*", { typing: JSON.stringify(active) })
            .exec()
          const frame = parseFrame(await stream.read())
          expect(frame).toMatchObject({ event: "typing", data: active })
          expect(frame.data.expiresInMs).toBeGreaterThan(0)
          expect(frame.data.expiresInMs).toBeLessThanOrEqual(5500)
          expect(frame.id).toBeUndefined()
          expect(await stream.read()).toBe("id: 0-0\n: heartbeat\n\n")
        } finally {
          stream.close()
        }
      } finally {
        broker.destroy()
      }
    })

    test("all sharing participants receive a receipt-position refresh once", async () => {
      const author = await singer()
      const reader = await singer()
      const observer = await singer()
      const privateMember = await singer()
      const { updateUserPreferences } = await import("@/core/preferences")
      await updateUserPreferences(testDatabase.db, privateMember.userId, { readReceipts: false })
      const { conversationId } = await identity.run(author, () =>
        createGroupConversation({
          name: "Planning",
          memberIds: [reader.userId, observer.userId, privateMember.userId],
          idempotencyKey: crypto.randomUUID()
        })
      )
      fixtureConversations.push(conversationId)
      await identity.run(author, () =>
        sendMessage({ conversationId, text: "Hello", idempotencyKey: crypto.randomUUID() })
      )
      const token = createReadToken(conversationId, reader.userId, 1)
      await identity.run(reader, () => markConversationRead(conversationId, 1, token))
      await identity.run(reader, () => markConversationRead(conversationId, 1, token))
      const deliveries = await testDatabase.db.select().from(activityDelivery)
      const receipts = deliveries.filter(
        (row) => row.change.kind === "conversation.receipts.changed" && row.change.conversationId === conversationId
      )
      expect(receipts.map((row) => row.userId).sort()).toEqual([author.userId, observer.userId].sort())
      expect(receipts.every((row) => row.pushAfter === null)).toBe(true)

      // Another read before the first refresh goes out adds only the recipient who has none waiting.
      await identity.run(observer, () =>
        markConversationRead(conversationId, 1, createReadToken(conversationId, observer.userId, 1))
      )
      const waiting = await testDatabase.db
        .select({ userId: activityDelivery.userId })
        .from(activityDelivery)
        .where(sql`${activityDelivery.change}->>'kind' = 'conversation.receipts.changed'`)
      expect(waiting.map((row) => row.userId).sort()).toEqual([author.userId, observer.userId, reader.userId].sort())
    })

    test("first Direct Message and exact retry create one recipient notification", async () => {
      const { sender, recipient, idempotencyKey, sent } = await direct()
      const retry = await identity.run(sender, () =>
        sendMessage({
          conversationId: sent.conversationId,
          text: "Private Message",
          idempotencyKey
        })
      )
      expect(retry.created).toBe(false)
      const rows = await testDatabase.db.select().from(activityDelivery)
      expect(rows).toHaveLength(2)
      expect(rows.filter((row) => row.userId === recipient.userId)).toHaveLength(1)
      // The sender's other tabs learn of the Message without a notification.
      const own = rows.find((row) => row.userId === sender.userId)
      expect(own?.change).toEqual({ kind: "message.created", conversationId: sent.conversationId, sequence: 1 })
      expect([own?.body, own?.pushAfter]).toEqual([null, null])
    })

    test("the database holds a Message's text only encrypted", async () => {
      const { recipient, sent } = await direct()
      const [stored] = await testDatabase.db.select().from(message).where(eq(message.id, sent.id))
      expect(stored?.text).toMatch(/^v1\.[0-9a-f]{8}\.[\w-]+$/)
      await dispatchActivity(outbox)
      expect(JSON.stringify(await messageDelivery(recipient.userId))).not.toContain("Private Message")
      await expect(
        testDatabase.db.update(message).set({ text: "Private Message" }).where(eq(message.id, sent.id)).execute()
      ).rejects.toMatchObject({ cause: { constraint: "message_text_encrypted_check" } })
    })

    test("outbox rolls back with the feature write", async () => {
      const member = await singer()
      await expect(
        testDatabase.db.transaction(async (tx) => {
          await queueActivity(tx, [member.userId], { kind: "posts.changed" })
          throw new Error("Rollback")
        })
      ).rejects.toThrow("Rollback")
      expect(await testDatabase.db.select().from(activityDelivery)).toHaveLength(0)
    })

    test("an independent SSE connection receives committed activity without fetching on an interval", async () => {
      const { recipient } = await direct()
      const stream = await streamAs(recipient)
      try {
        expect(await stream.read()).toContain("event: ready")
        expect((await dispatchActivity(outbox)).processed).toBe(2)
        expect((await messageDelivery(recipient.userId)).publishedAt).not.toBeNull()
        const update = await stream.read()
        expect(update).toContain("event: activity")
        expect(update).toContain('"kind":"message.created"')
        expect(update).toContain('"description":"Private Message"')
        expect(update).toContain('"title":"Singer"')
        expect(push).not.toHaveBeenCalled()
      } finally {
        stream.close()
      }
    })

    test("opting out after a Message is queued suppresses the alert but preserves delivery and unread state", async () => {
      const { recipient, sent } = await direct()
      const delivery = await messageDelivery(recipient.userId)
      const { updateNotificationPreferences, getConversationUnread } = await import("@csk-hub/api-client")
      const client = harness.client(recipient.cookie)
      expect((await updateNotificationPreferences({ client, body: { notifyMessages: false } })).data).toEqual({
        notifyMessages: false,
        notifyPosts: true
      })
      const stream = await streamAs(recipient)
      try {
        await stream.read()
        await dispatchActivity(outbox)
        const update = parseFrame(await stream.read())
        expect(update.data).toMatchObject({
          kind: "message.created",
          conversationId: sent.conversationId,
          notify: false
        })
        expect(update.data.toast).toBeUndefined()
        expect(update.data.href).toBeUndefined()
        expect((await getConversationUnread({ client })).data?.count).toBe(1)
        await makePushDue()
        await dispatchActivity(outbox)
        expect(push).not.toHaveBeenCalled()
        expect((await storedDelivery(delivery.id)).pushCompletedAt).not.toBeNull()
      } finally {
        stream.close()
      }
    })

    test("a Message push retry rechecks notification choices rather than using enqueue-time preferences", async () => {
      const { recipient } = await direct()
      await makePushDue()
      push.mockResolvedValueOnce({
        success: false,
        error: "deliveryFailed",
        accepted: 0,
        failed: 1,
        failureCategories: {}
      })
      using logs = captureLogs()
      await dispatchActivity(outbox)
      expect(push).toHaveBeenCalledTimes(1)
      expect((await messageDelivery(recipient.userId)).pushCompletedAt).toBeNull()
      expect(logs.warn).toHaveBeenCalledWith("realtime.push.retry", { deliveryId: expect.any(String), attempts: 1 })
      const { updateNotificationPreferences } = await import("@csk-hub/api-client")
      await updateNotificationPreferences({ client: harness.client(recipient.cookie), body: { notifyMessages: false } })
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).toHaveBeenCalledTimes(1)
      expect((await messageDelivery(recipient.userId)).pushCompletedAt).not.toBeNull()
    })

    test("Group previews retain the send-time group name and push notifications name the sender", async () => {
      const sender = await singer()
      const recipient = await singer()
      const group = await identity.run(sender, () =>
        createGroupConversation({
          name: "Planning",
          memberIds: [recipient.userId],
          idempotencyKey: crypto.randomUUID()
        })
      )
      fixtureConversations.push(group.conversationId)
      const text = "  Hello\n  choir 👨‍👩‍👧‍👦  "
      await identity.run(sender, () =>
        sendMessage({ conversationId: group.conversationId, text, idempotencyKey: crypto.randomUUID() })
      )
      await testDatabase.db
        .update(groupConversation)
        .set({ name: "Renamed" })
        .where(eq(groupConversation.conversationId, group.conversationId))
      const delivery = await messageDelivery(recipient.userId)
      expect(delivery.change.toast).toEqual({
        title: { key: "groupMessage", values: { sender: "Singer", conversation: "Planning" } }
      })
      expect(delivery.body).toBeNull()
      expect(delivery.title).toBe("Singer")
      const stream = await streamAs(recipient)
      try {
        await stream.read()
        await dispatchActivity(outbox)
        // Group creation can arrive in a separate SSE chunk before its first Message.
        let update = ""
        while (!update.includes('"kind":"message.created"')) update += await stream.read()
        expect(update).toContain('"conversation":"Planning"')
        expect(update).toContain('"sender":"Singer"')
        expect(update).toContain('"description":"Hello choir 👨‍👩‍👧‍👦"')
      } finally {
        stream.close()
      }
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).toHaveBeenCalledTimes(1)
      const [database, userId, notification] = push.mock.calls[0]
      expect(database).toBe(testDatabase.db)
      expect(userId).toBe(recipient.userId)
      expect(notification).toEqual({
        title: "Singer",
        body: text.trim(),
        url: `/messages/${group.conversationId}`,
        tag: delivery.id
      })
    })

    test("a visible toast cancels fallback without advancing the unread cursor", async () => {
      const { recipient, sent } = await direct()
      const delivery = await messageDelivery(recipient.userId)
      const response = await acknowledge(recipient, delivery.id)
      expect(response.status).toBe(204)
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).not.toHaveBeenCalled()
      const [cursor] = await testDatabase.db
        .select()
        .from(conversationReadState)
        .where(
          and(
            eq(conversationReadState.userId, recipient.userId),
            eq(conversationReadState.conversationId, sent.conversationId)
          )
        )
      expect(cursor?.lastReadSequence).toBe(0)
    })

    test("only rendered signed history cancels a Conversation notification", async () => {
      const { recipient, sent } = await direct()
      await expect(
        identity.run(recipient, () => markConversationRead(sent.conversationId, 1, "forged"))
      ).rejects.toMatchObject({ kind: "read-position-invalid" })
      const token = createReadToken(sent.conversationId, recipient.userId, sent.sequence)
      await identity.run(recipient, () => markConversationRead(sent.conversationId, sent.sequence, token))
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).not.toHaveBeenCalled()
      expect((await messageDelivery(recipient.userId)).acknowledgedAt).not.toBeNull()
    })

    test("cross-User, cross-origin and revoked-session acknowledgements fail closed", async () => {
      const { sender, recipient } = await direct()
      const delivery = await messageDelivery(recipient.userId)
      expect((await acknowledge(sender, delivery.id)).status).toBe(404)
      expect((await acknowledge(recipient, delivery.id, "https://elsewhere.test")).status).toBe(403)
      expect((await acknowledge(recipient, delivery.id, null)).status).toBe(403)
      await testDatabase.db.delete(session).where(eq(session.id, recipient.sessionId))
      expect((await acknowledge(recipient, delivery.id)).status).toBe(401)
      expect((await messageDelivery(recipient.userId)).acknowledgedAt).toBeNull()
    })

    test("streams answer 204 without a session or under impersonation, and refuse foreign origins", async () => {
      const { sender, recipient } = await direct()
      expect((await openStream(undefined)).status).toBe(204)
      expect((await openStream(recipient.cookie, { origin: "https://elsewhere.test" })).status).toBe(403)
      await testDatabase.db
        .update(session)
        .set({ impersonatedBy: sender.userId })
        .where(eq(session.id, recipient.sessionId))
      expect((await openStream(recipient.cookie)).status).toBe(204)
      const delivery = await messageDelivery(recipient.userId)
      expect((await acknowledge(recipient, delivery.id)).status).toBe(401)
      expect((await messageDelivery(recipient.userId)).acknowledgedAt).toBeNull()
    })

    test("stream frames follow the documented event schemas", async () => {
      const { recipient } = await direct()
      const stream = await streamAs(recipient)
      try {
        const ready = parseFrame(await stream.read())
        expect(ready.event).toBe("ready")
        expect(activityReadySchema.parse(ready.data)).toEqual({ reset: true })
        await dispatchActivity(outbox)
        const activity = parseFrame(await stream.read())
        expect(activity.event).toBe("activity")
        expect(activity.id).toMatch(/^\d+-\d+$/)
        expect(activityEventSchema.parse(activity.data)).toMatchObject({
          kind: "message.created",
          notify: true,
          href: expect.stringMatching(/^\/messages\//)
        })
      } finally {
        stream.close()
      }
    })

    test("concurrent dispatches send one Direct Message push with the sender and Conversation link", async () => {
      const { recipient, sent } = await direct()
      await makePushDue()
      await Promise.all([dispatchActivity(outbox), dispatchActivity(outbox)])
      expect(push).toHaveBeenCalledTimes(1)
      const [database, userId, notification] = push.mock.calls[0]
      expect(database).toBe(testDatabase.db)
      expect(userId).toBe(recipient.userId)
      expect(notification).toMatchObject({
        title: "Singer",
        body: "Private Message",
        url: `/messages/${sent.conversationId}`
      })
    })

    test("broker failure preserves publication for retry while offline push still works", async () => {
      using logs = captureLogs()
      const { recipient } = await direct()
      await makePushDue()
      await dispatchActivity({ ...outbox, connectBroker: () => connectActivityBroker("redis://127.0.0.1:1") })
      expect(push).toHaveBeenCalledTimes(1)
      const { id, publishedAt } = await messageDelivery(recipient.userId)
      expect(publishedAt).toBeNull()
      expect(logs.warn).toHaveBeenCalledWith("realtime.redis.connection-error", { err: expect.any(Error) })
      expect(logs.warn).toHaveBeenCalledWith("realtime.publish.retry", { deliveryId: id, err: expect.any(Error) })
      await testDatabase.db.update(activityDelivery).set({ publishAfter: new Date(0) })
      await dispatchActivity(outbox)
      expect((await messageDelivery(recipient.userId)).publishedAt).not.toBeNull()
      expect(push).toHaveBeenCalledTimes(1)
    })

    test("failed push retries with backoff until the attempt bound, then gives up", async () => {
      using logs = captureLogs()
      const { recipient } = await direct()
      const failed: NotificationDeliveryResult = {
        success: false,
        error: "deliveryFailed",
        accepted: 0,
        failed: 1,
        failureCategories: {}
      }
      push.mockResolvedValue(failed)
      await makePushDue()
      await dispatchActivity(outbox)
      const retried = await messageDelivery(recipient.userId)
      expect(retried.pushCompletedAt).toBeNull()
      expect(logs.warn).toHaveBeenCalledWith("realtime.push.retry", { deliveryId: retried.id, attempts: 1 })
      // The database clock scheduled the retry, so compare with it rather than this process's clock.
      const [retry] = await testDatabase.db
        .select({ inMs: sql<number>`(extract(epoch from ${activityDelivery.pushAfter} - now()) * 1000)::float8` })
        .from(activityDelivery)
        .where(eq(activityDelivery.id, retried.id))
      expect(retry?.inMs).toBeGreaterThan(0)

      await testDatabase.db
        .update(activityDelivery)
        .set({ attempts: MAX_DELIVERY_ATTEMPTS - 1 })
        .where(eq(activityDelivery.id, retried.id))
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).toHaveBeenCalledTimes(2)
      expect((await messageDelivery(recipient.userId)).pushCompletedAt).not.toBeNull()
      expect(logs.error).toHaveBeenCalledWith("realtime.push.abandoned", {
        deliveryId: retried.id,
        attempts: MAX_DELIVERY_ATTEMPTS
      })
    })

    test("a departed Group member receives no queued future Message notification", async () => {
      const sender = await singer()
      const recipient = await singer()
      const group = await identity.run(sender, () =>
        createGroupConversation({
          name: "Planning",
          memberIds: [recipient.userId],
          idempotencyKey: crypto.randomUUID()
        })
      )
      fixtureConversations.push(group.conversationId)
      await identity.run(sender, () =>
        sendMessage({
          conversationId: group.conversationId,
          text: "Future activity",
          idempotencyKey: crypto.randomUUID()
        })
      )
      await identity.run(recipient, () => leaveGroupConversation(group.conversationId))
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).not.toHaveBeenCalled()
      expect(await redis.exists(activityStreamKey(recipient.userId))).toBe(1) // personal departure invalidation only
      const entries = await redis.xRange(activityStreamKey(recipient.userId), "-", "+")
      const delivery = await messageDelivery(recipient.userId)
      expect(entries?.some((entry) => entry.message.delivery === delivery.id)).toBe(false)
    })

    test("reconnect replays retained events and invalid cursors still reconcile", async () => {
      const { recipient } = await direct()
      await dispatchActivity(outbox)
      const replay = await streamAs(recipient, "0-0")
      try {
        expect(await replay.read()).toContain("event: ready")
        expect(await replay.read()).toContain("message.created")
      } finally {
        replay.close()
      }
      const invalid = await streamAs(recipient, "invalid-cursor")
      try {
        expect(await invalid.read()).toContain("event: ready")
      } finally {
        invalid.close()
      }
    })

    test("routine reconnects avoid resetting, but trimmed history requests a reset", async () => {
      const { recipient } = await direct()
      await dispatchActivity(outbox)
      const key = activityStreamKey(recipient.userId)
      const entries = await redis.xRange(key, "-", "+")
      const cursor = entries?.[0]?.id
      if (!cursor) throw new Error("Expected a stream entry")
      const resumed = await streamAs(recipient, cursor)
      try {
        expect(await resumed.read()).toContain('"reset":false')
      } finally {
        resumed.close()
      }
      const trimmed = await streamAs(recipient, "0-0")
      try {
        expect(await trimmed.read()).toContain('"reset":true')
        expect(await trimmed.read()).toContain("message.created")
      } finally {
        trimmed.close()
      }
    })

    test("chat is delivered before an older public Post fan-out is drained", async () => {
      const { recipient } = await direct()
      const member = await singer()
      await testDatabase.db.insert(activityDelivery).values(
        Array.from({ length: 100 }, () => ({
          userId: member.userId,
          change: { kind: "posts.changed" as const },
          createdAt: new Date(0)
        }))
      )
      // Due a moment ago: Docker's database clock can step back past the moment it was queued.
      await testDatabase.db
        .update(activityDelivery)
        .set({ publishAfter: sql`now() - interval '1 minute'` })
        .where(eq(activityDelivery.id, (await messageDelivery(recipient.userId)).id))
      await dispatchActivity(outbox)
      expect((await messageDelivery(recipient.userId)).publishedAt).not.toBeNull()
      const rows = await testDatabase.db.select().from(activityDelivery)
      expect(rows.filter((row) => row.change.kind === "posts.changed" && !row.publishedAt).length).toBeGreaterThan(0)
    })

    test("a dispatch wave sends to multiple recipients concurrently with a fixed bound", async () => {
      const recipients = await Promise.all(Array.from({ length: 12 }, () => singer()))
      await testDatabase.db.transaction((tx) =>
        queueActivity(
          tx,
          recipients.map(({ userId }) => userId),
          { kind: "notification.created" },
          { body: "Test fallback" }
        )
      )
      await makePushDue()
      let active = 0
      let maximum = 0
      push.mockImplementation(async () => {
        maximum = Math.max(maximum, ++active)
        await Bun.sleep(20)
        active--
        return { success: true, accepted: 1, failed: 0, failureCategories: {} }
      })
      await dispatchActivity(outbox)
      expect(push).toHaveBeenCalledTimes(12)
      expect(maximum).toBeGreaterThan(1)
      expect(maximum).toBeLessThanOrEqual(5)
      expect((await testDatabase.db.select().from(activityDelivery)).every((row) => row.leaseToken === null)).toBe(true)
    })

    test("Admin broadcast push uses one immediate bulk call and never queues fallback push", async () => {
      const recipients = await Promise.all(Array.from({ length: 8 }, () => singer()))
      const ids = recipients.map(({ userId }) => userId)
      const { updateNotificationPreferences } = await import("@csk-hub/api-client")
      await updateNotificationPreferences({
        client: harness.client(recipients[0].cookie),
        body: { notifyMessages: false, notifyPosts: false }
      })
      const admin = await singer({ role: "admin" })
      const response = await harness.request("/api/v1/broadcasts", {
        cookie: admin.cookie,
        body: { message: "  Rehearsal moved  ", userIds: ids }
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ success: true, delivery: "sent" })
      expect(push).toHaveBeenCalledTimes(1)
      expect(push).toHaveBeenCalledWith(testDatabase.db, ids, { body: "Rehearsal moved" })
      expect((await testDatabase.db.select().from(activityDelivery)).every((row) => row.pushAfter === null)).toBe(true)
      const stream = await streamAs(recipients[0])
      try {
        await stream.read()
        await dispatchActivity(outbox)
        const update = await stream.read()
        expect(update).toContain('"toast":{"title":{"key":"notification"},"description":"Rehearsal moved"}')
        expect(push).toHaveBeenCalledTimes(1)
      } finally {
        stream.close()
      }
    })

    test("revoking a connected session prevents the next event from being exposed", async () => {
      const { recipient } = await direct()
      const stream = await streamAs(recipient)
      try {
        await stream.read()
        await testDatabase.db.delete(session).where(eq(session.id, recipient.sessionId))
        await dispatchActivity(outbox)
        const next = await stream.read()
        expect(next).not.toContain("message.created")
        // The client reloads its session at once instead of reconnecting into a refusal.
        expect(next).toContain("event: unauthorized")
      } finally {
        stream.close()
      }
    })

    test("published Post events and personal reads propagate, Draft content stays private", async () => {
      const member = await singer()
      const content = {
        originalLocale: "sv" as const,
        translations: [],
        title: "Private Draft",
        body: { type: "doc" as const, content: [] },
        publisherGroupId: null,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: true,
        targets: []
      }
      const post = await createPost(testDatabase.db, { authorId: member.userId, content, publish: false })
      expect(await testDatabase.db.select().from(activityDelivery)).toHaveLength(0)
      await saveDraft(testDatabase.db, { authorId: member.userId, postId: post.id, content, publish: true })
      expect((await testDatabase.db.select().from(activityDelivery))[0]?.change).toEqual({ kind: "posts.changed" })
      expect((await getUnreadState(testDatabase.db, member.userId)).nextChangeAt?.getTime()).toBeGreaterThan(Date.now())
      await markPostRead(testDatabase.db, { userId: member.userId, postId: post.id })
      expect(
        (await testDatabase.db.select().from(activityDelivery)).some(
          (row) => row.change.kind === "posts.unread.changed"
        )
      ).toBe(true)
      expect((await getUnreadState(testDatabase.db, member.userId)).nextChangeAt).toBeNull()
      await unpublishPost(testDatabase.db, post.id)
      expect(
        (await testDatabase.db.select().from(activityDelivery)).filter((row) => row.change.kind === "posts.changed")
      ).toHaveLength(2)
    })

    test("Post opt-out covers publication and mentions while opted-in readers still receive posts and unread counts", async () => {
      const author = await singer()
      const muted = await singer()
      const subscribed = await singer()
      const { updateNotificationPreferences } = await import("@csk-hub/api-client")
      const content = {
        originalLocale: "sv" as const,
        translations: [],
        title: "Choir announcement",
        body: mentioning(muted.userId),
        publisherGroupId: null,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: true,
        targets: []
      }
      await createPost(testDatabase.db, { authorId: author.userId, content, publish: true })
      // Muted is mentioned, but their later preference overrides the queued mention. The other
      // member has only disabled Messages, so an ordinary Post is still delivered.
      await updateNotificationPreferences({ client: harness.client(muted.cookie), body: { notifyPosts: false } })
      await updateNotificationPreferences({
        client: harness.client(subscribed.cookie),
        body: { notifyMessages: false }
      })
      const mutedStream = await streamAs(muted)
      const enabledStream = await streamAs(subscribed)
      try {
        await mutedStream.read()
        await enabledStream.read()
        await dispatchActivity(outbox)
        const mutedUpdate = parseFrame(await mutedStream.read())
        expect(mutedUpdate.data).toMatchObject({ kind: "posts.changed", notify: false })
        expect(mutedUpdate.data.toast).toBeUndefined()
        expect(mutedUpdate.data.href).toBeUndefined()
        const enabledUpdate = parseFrame(await enabledStream.read())
        expect(enabledUpdate.data).toMatchObject({ kind: "posts.changed", notify: true })
        expect(enabledUpdate.data.toast?.description).toBe(content.title)
        expect((await getUnreadState(testDatabase.db, muted.userId)).count).toBe(1)
        expect((await getUnreadState(testDatabase.db, subscribed.userId)).count).toBe(1)
        await makePushDue()
        await dispatchActivity(outbox)
        expect(push).toHaveBeenCalledTimes(1)
        expect(push.mock.calls[0][1]).toBe(subscribed.userId)
      } finally {
        mutedStream.close()
        enabledStream.close()
      }
    })

    test("a delayed mention cannot reveal a recalled Post", async () => {
      const author = await singer()
      const reader = await singer()
      const content = {
        originalLocale: "sv" as const,
        translations: [],
        title: "Recalled announcement",
        body: mentioning(reader.userId),
        publisherGroupId: null,
        audienceMembership: EVERY_STATUS,
        visibility: NOBODY_ELSE,
        audienceAll: true,
        targets: []
      }
      const post = await createPost(testDatabase.db, { authorId: author.userId, content, publish: true })
      const [notice] = await testDatabase.db
        .select()
        .from(activityDelivery)
        .where(eq(activityDelivery.userId, reader.userId))
      expect(await activityPolicy.canDeliver(testDatabase.db, notice)).toBe(true)
      await unpublishPost(testDatabase.db, post.id)
      expect(await activityPolicy.canDeliver(testDatabase.db, notice)).toBe(false)
      await makePushDue()
      await dispatchActivity(outbox)
      expect(push).not.toHaveBeenCalled()
    })

    test("recipient search treats wildcard characters and backslashes literally", async () => {
      const literal = await singer()
      const other = await singer()
      await testDatabase.db.update(user).set({ name: "Singer %_\\" }).where(eq(user.id, literal.userId))
      await testDatabase.db.update(user).set({ name: "Singer ordinary" }).where(eq(user.id, other.userId))
      for (const search of ["%", "_", "\\"]) {
        const result = await searchNotificationRecipients(testDatabase.db, search)
        expect(result.requiresPush).toBe(false)
        expect(result.users.map(({ id }) => id)).toEqual([literal.userId])
      }
      await testDatabase.db.update(user).set({ banned: true }).where(eq(user.id, literal.userId))
      expect((await searchNotificationRecipients(testDatabase.db, "%")).users).toEqual([])
    })

    test("notifications include active Users without push subscriptions", async () => {
      const member = await singer()
      const inactive = await singer()
      await testDatabase.db.update(user).set({ banned: true }).where(eq(user.id, inactive.userId))
      push.mockResolvedValueOnce({
        success: false,
        error: "noActiveSubscriptions",
        accepted: 0,
        failed: 0,
        failureCategories: {}
      })
      expect(await notifyUsers(broadcast, { message: "Rehearsal moved" })).toEqual({
        success: true,
        delivery: "queued",
        queued: 1
      })
      const rows = await testDatabase.db.select().from(activityDelivery)
      expect(rows).toHaveLength(1)
      expect(rows[0]?.userId).toBe(member.userId)
      expect(rows[0]?.pushAfter).toBeNull()
    })

    test("the next deadline respects active leases and ignores acknowledged push", async () => {
      const { recipient } = await direct()
      await dispatchActivity(outbox)
      const delivery = await messageDelivery(recipient.userId)
      await testDatabase.db
        .update(activityDelivery)
        .set({
          pushAfter: sql`now() + interval '2 seconds'`,
          leaseUntil: sql`now() + interval '5 seconds'`,
          leaseToken: crypto.randomUUID()
        })
        .where(eq(activityDelivery.id, delivery.id))
      const delay = await nextActivityDelay(testDatabase.db)
      expect(delay).toBeGreaterThan(4_000)
      expect(delay).toBeLessThanOrEqual(5_000)
      await testDatabase.db
        .update(activityDelivery)
        .set({ acknowledgedAt: new Date() })
        .where(eq(activityDelivery.id, delivery.id))
      expect(await nextActivityDelay(testDatabase.db)).toBeNull()
    })

    test("a woken worker publishes immediately and sends push once the grace period ends", async () => {
      await withWorker(async (worker) => {
        const { recipient } = await direct()
        const delivery = await messageDelivery(recipient.userId)
        if (!delivery.pushAfter) throw new Error("Expected a push deadline")
        expect(delivery.pushAfter.getTime() - delivery.createdAt.getTime()).toBe(PUSH_GRACE_MS)
        worker.wake()
        await waitUntil(async () => (await storedDelivery(delivery.id)).publishedAt !== null)
        expect(push).not.toHaveBeenCalled()
        // End the grace period early rather than waiting it out; the worker recomputes its deadline.
        const [{ pushAfter } = { pushAfter: null }] = await testDatabase.db
          .update(activityDelivery)
          .set({ pushAfter: sql`now() + interval '200 milliseconds'` })
          .where(eq(activityDelivery.id, delivery.id))
          .returning({ pushAfter: activityDelivery.pushAfter })
        worker.wake()
        await waitUntil(async () => (await storedDelivery(delivery.id)).pushCompletedAt !== null)
        const completed = await storedDelivery(delivery.id)
        // Both timestamps come from Postgres; the container and host clocks can differ.
        expect(completed.pushCompletedAt?.getTime()).toBeGreaterThanOrEqual(pushAfter?.getTime() ?? Infinity)
        expect(push).toHaveBeenCalledTimes(1)
      })
    })

    test("acknowledgement during the grace period cancels the worker's push", async () => {
      await withWorker(async (worker) => {
        const { recipient } = await direct()
        const delivery = await messageDelivery(recipient.userId)
        await testDatabase.db
          .update(activityDelivery)
          .set({ pushAfter: sql`now() + interval '400 milliseconds'` })
          .where(eq(activityDelivery.id, delivery.id))
        worker.wake()
        await waitUntil(async () => (await storedDelivery(delivery.id)).publishedAt !== null)
        expect((await acknowledge(recipient, delivery.id)).status).toBe(204)
        await Bun.sleep(800)
        expect(push).not.toHaveBeenCalled()
        expect(await nextActivityDelay(testDatabase.db)).toBeNull()
      })
    })

    test("a starting worker resumes pending work left by an earlier runner, with no request", async () => {
      const member = await singer()
      const id = await enqueue(member.userId)
      await withWorker(async () => {
        await waitUntil(async () => (await storedDelivery(id)).publishedAt !== null)
      })
    })

    test("a worker takes over an abandoned lease once it expires, without being woken", async () => {
      const member = await singer()
      const id = await enqueue(member.userId)
      await testDatabase.db
        .update(activityDelivery)
        .set({ leaseToken: crypto.randomUUID(), leaseUntil: sql`now() + interval '300 milliseconds'` })
        .where(eq(activityDelivery.id, id))
      await withWorker(async () => {
        expect((await storedDelivery(id)).publishedAt).toBeNull()
        await waitUntil(async () => (await storedDelivery(id)).publishedAt !== null)
      })
    })

    test("an idle worker notices work committed elsewhere on its next poll", async () => {
      const member = await singer()
      await withWorker(
        async () => {
          await Bun.sleep(50)
          const id = await enqueue(member.userId)
          await waitUntil(async () => (await storedDelivery(id)).publishedAt !== null)
        },
        { idlePollMs: 200 }
      )
    })

    test("concurrent runners deliver every record exactly once", async () => {
      const recipients = await Promise.all(Array.from({ length: 4 }, () => singer()))
      await testDatabase.db.transaction(async (tx) => {
        for (let round = 0; round < 5; round++) {
          await queueActivity(
            tx,
            recipients.map(({ userId }) => userId),
            { kind: "notification.created" },
            { body: `Round ${round}` }
          )
        }
      })
      await makePushDue()
      push.mockImplementation(async () => {
        await Bun.sleep(5)
        return { success: true, accepted: 1, failed: 0, failureCategories: {} }
      })
      await withWorker(() =>
        withWorker(() =>
          waitUntil(async () =>
            (await testDatabase.db.select().from(activityDelivery)).every((row) => row.pushCompletedAt !== null)
          )
        )
      )
      expect(push).toHaveBeenCalledTimes(20)
      const published = new Set<string>()
      let entries = 0
      for (const { userId } of recipients) {
        for (const entry of (await redis.xRange(activityStreamKey(userId), "-", "+")) ?? []) {
          entries++
          published.add(entry.message.delivery ?? "")
        }
      }
      expect(entries).toBe(20)
      expect(published.size).toBe(20)
    })

    test("a failed push is retried after a bounded backoff, then completes", async () => {
      using logs = captureLogs()
      const recipient = await singer()
      await testDatabase.db.transaction((tx) =>
        queueActivity(tx, [recipient.userId], { kind: "notification.created" }, { body: "Retry me" })
      )
      await makePushDue()
      push.mockResolvedValueOnce({
        success: false,
        error: "deliveryFailed",
        accepted: 0,
        failed: 1,
        failureCategories: {}
      })
      await withWorker(async (worker) => {
        // The attempt records its outcome as it releases the lease, after the provider has answered.
        await waitUntil(
          async () =>
            push.mock.calls.length === 1 &&
            (await testDatabase.db.select().from(activityDelivery))[0]?.leaseToken === null
        )
        const [failed] = await testDatabase.db
          .select({
            pushCompletedAt: activityDelivery.pushCompletedAt,
            retryInMs: sql<number>`(extract(epoch from ${activityDelivery.pushAfter} - now()) * 1000)::float8`
          })
          .from(activityDelivery)
        expect(failed?.pushCompletedAt).toBeNull()
        // The first retry waits two seconds; later ones back off to at most a minute.
        expect(failed?.retryInMs).toBeGreaterThan(1_000)
        // Make the retry due now rather than waiting out the backoff.
        await makePushDue()
        worker.wake()
        await waitUntil(async () => (await testDatabase.db.select().from(activityDelivery))[0]?.pushCompletedAt != null)
      })
      expect(push).toHaveBeenCalledTimes(2)
      expect(logs.warn).toHaveBeenCalledWith("realtime.push.retry", { deliveryId: expect.any(String), attempts: 1 })
    })

    test("a stopped worker leaves no lease behind and claims nothing more", async () => {
      const member = await singer()
      const worker = startActivityWorker(outbox)
      await worker.stop()
      const id = await enqueue(member.userId)
      worker.wake()
      await Bun.sleep(300)
      const stored = await storedDelivery(id)
      expect(stored.publishedAt).toBeNull()
      expect(stored.leaseToken).toBeNull()
    })

    test("pending work reports its count and the age of the oldest record", async () => {
      const member = await singer()
      const old = await enqueue(member.userId)
      await enqueue(member.userId)
      const done = await enqueue(member.userId)
      await testDatabase.db
        .update(activityDelivery)
        .set({ createdAt: sql`now() - interval '5 minutes'` })
        .where(eq(activityDelivery.id, old))
      await testDatabase.db
        .update(activityDelivery)
        .set({ publishedAt: new Date() })
        .where(eq(activityDelivery.id, done))
      const stats = await pendingActivityStats(testDatabase.db)
      expect(stats.pending).toBe(2)
      expect(stats.oldestAgeMs).toBeGreaterThanOrEqual(299_000)
      expect(stats.oldestAgeMs).toBeLessThan(310_000)
    })

    test("retention runs independently of dispatch and preserves recent pending work", async () => {
      using logs = captureLogs()
      const member = await singer()
      const expired = await enqueue(member.userId)
      const recent = await enqueue(member.userId)
      await testDatabase.db
        .update(activityDelivery)
        .set({ createdAt: sql`now() - interval '8 days'` })
        .where(eq(activityDelivery.id, expired))
      await pruneActivity(testDatabase.db)
      expect(logs.warn).toHaveBeenCalledWith("realtime.delivery.expired", { count: 1 })
      const rows = await testDatabase.db.select().from(activityDelivery)
      expect(rows.map(({ id }) => id)).toEqual([recent])
    })
  })
}
