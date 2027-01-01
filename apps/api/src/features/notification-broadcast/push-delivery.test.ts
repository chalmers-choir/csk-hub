import { afterEach, beforeEach, describe, expect, jest, mock, spyOn, test } from "bun:test"
import { createECDH } from "node:crypto"
import https from "node:https"
import { captureLogs } from "@test/logs"
import type { Database } from "@/core/db"

let subscriptions: Record<string, unknown>[] = []
const where = mock(async () => subscriptions)
const select = mock(() => ({ from: () => ({ innerJoin: () => ({ where }) }) }))
const updateWhere = mock(async () => undefined)
const set = mock(() => ({ where: updateWhere }))
const update = mock(() => ({ set }))
const sendNotification = mock(
  async (_subscription: unknown, _payload: string, _options: { agent: https.Agent; timeout: number }): Promise<void> =>
    undefined
)
const database = { select, update } as unknown as Database
const { WebPushError } = await import("web-push")
mock.module("web-push", () => ({
  setVapidDetails: () => undefined,
  sendNotification,
  WebPushError
}))

const delivery = await import("@/core/notifications/send-push-notification")

beforeEach(() => {
  subscriptions = []
  select.mockClear()
  updateWhere.mockClear()
  set.mockClear()
  sendNotification.mockReset()
  sendNotification.mockResolvedValue(undefined)
})

const activeSubscription = {
  id: "subscription-1",
  userId: "user-1",
  endpoint: "https://fcm.googleapis.com/fcm/send/test-subscription",
  p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
  auth: "AAAAAAAAAAAAAAAAAAAAAA",
  failureCount: 0
}

describe("push delivery", () => {
  test("delivery returns noRecipients without querying subscriptions", async () => {
    expect(await delivery.sendToUsers(database, [], { body: "Hello" })).toEqual({
      success: false,
      error: "noRecipients",
      accepted: 0,
      failed: 0,
      failureCategories: {}
    })
    expect(select).not.toHaveBeenCalled()
  })

  test("delivery carries the link and tag a feature sets", async () => {
    subscriptions = [activeSubscription]
    expect(
      await delivery.sendToUser(database, "user-1", { body: "Hello", url: "/news/post-1", tag: "posts:post-1" })
    ).toEqual({
      success: true,
      accepted: 1,
      failed: 0,
      failureCategories: {}
    })
    expect(sendNotification).toHaveBeenCalledWith(
      expect.anything(),
      JSON.stringify({ title: "CSK Hub", body: "Hello", url: "/news/post-1", tag: "posts:post-1" }),
      expect.objectContaining({ agent: expect.any(Object) })
    )
  })

  test("delivery sends a link as its normalized path", async () => {
    subscriptions = [activeSubscription]
    await delivery.sendToUser(database, "user-1", { body: "Hello", url: "/news/../news/post-1" })
    expect(sendNotification).toHaveBeenCalledWith(
      expect.anything(),
      JSON.stringify({ title: "CSK Hub", body: "Hello", url: "/news/post-1" }),
      expect.anything()
    )
  })

  test("delivery links into another CSK application, and nowhere else", async () => {
    subscriptions = [activeSubscription]
    const notification = { title: "Klokkylen", body: "Hello", url: "https://klokkylen.chalmerssangkor.se/admin" }
    await delivery.sendToUser(database, "user-1", notification)
    expect(sendNotification.mock.calls[0]?.[1]).toBe(JSON.stringify(notification))
    await expect(
      delivery.sendToUser(database, "user-1", { ...notification, url: "https://evil.example/" })
    ).rejects.toThrow("CSK application")
  })

  test("delivery uses the supplied notification title", async () => {
    subscriptions = [activeSubscription]
    const notification = { title: "Singer", body: "Hello" }
    await delivery.sendToUser(database, "user-1", notification)
    expect(sendNotification.mock.calls[0]?.[1]).toBe(JSON.stringify(notification))
  })

  test("delivery refuses a link that leaves CSK", async () => {
    subscriptions = [activeSubscription]
    for (const url of ["https://example.test", "//example.test/news", "/\\example.test/news", "news"]) {
      await expect(delivery.sendToUser(database, "user-1", { body: "Hello", url })).rejects.toThrow("a path in Hub")
    }
    expect(sendNotification).not.toHaveBeenCalled()
  })
})

afterEach(() => jest.useRealTimers())

test("a partial delivery still succeeds and reports the failed share", async () => {
  using logs = captureLogs()
  subscriptions = [activeSubscription, { ...activeSubscription, id: "subscription-2" }]
  sendNotification.mockRejectedValueOnce(new Error("Provider unavailable"))

  expect(await delivery.sendToAll(database, { body: "Hello" })).toEqual({
    success: true,
    accepted: 1,
    failed: 1,
    failureCategories: { transport: 1 }
  })
  expect(sendNotification).toHaveBeenCalledTimes(2)
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: {},
    accepted: 1,
    failed: 1,
    failureCategories: { transport: 1 }
  })
})

test("delivery processes the queue with at most five simultaneous sends", async () => {
  subscriptions = Array.from({ length: 7 }, (_, index) => ({ ...activeSubscription, id: `subscription-${index}` }))
  const releases: (() => void)[] = []
  let inFlight = 0
  let maximumInFlight = 0
  sendNotification.mockImplementation(async () => {
    inFlight += 1
    maximumInFlight = Math.max(maximumInFlight, inFlight)
    await new Promise<void>((resolve) => releases.push(resolve))
    inFlight -= 1
  })
  const result = delivery.sendToAll(database, { body: "Hello" })
  await Bun.sleep(0)
  expect(sendNotification).toHaveBeenCalledTimes(5)
  for (const release of releases.splice(0)) release()
  await Bun.sleep(0)
  expect(sendNotification).toHaveBeenCalledTimes(7)
  for (const release of releases.splice(0)) release()
  expect(await result).toMatchObject({ accepted: 7, failed: 0 })
  expect(maximumInFlight).toBe(5)
})

test("a provider that never settles times out without losing successful deliveries", async () => {
  using logs = captureLogs()
  jest.useFakeTimers()
  subscriptions = [activeSubscription, { ...activeSubscription, id: "subscription-2" }]
  const started = Promise.withResolvers<void>()
  const destroy = spyOn(https.Agent.prototype, "destroy")
  try {
    sendNotification.mockImplementationOnce(() => {
      started.resolve()
      return new Promise<void>(() => undefined)
    })
    const result = delivery.sendToAll(database, { body: "Hello" })
    await started.promise
    jest.advanceTimersByTime(10_000)
    expect(await result).toMatchObject({ success: true, accepted: 1, failed: 1, failureCategories: { timeout: 1 } })
    expect(destroy).toHaveBeenCalledTimes(2)
  } finally {
    destroy.mockRestore()
  }
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: {},
    accepted: 1,
    failed: 1,
    failureCategories: { timeout: 1 }
  })
})

test("a stalled bookkeeping write cannot turn provider acceptance into a delivery failure", async () => {
  using logs = captureLogs()
  jest.useFakeTimers()
  subscriptions = [activeSubscription]
  const started = Promise.withResolvers<void>()
  updateWhere.mockImplementationOnce(() => {
    started.resolve()
    return new Promise<undefined>(() => undefined)
  })
  const result = delivery.sendToAll(database, { body: "Hello" })
  await started.promise
  jest.advanceTimersByTime(2_000)
  expect(await result).toMatchObject({ success: true, accepted: 1, failed: 0, failureCategories: { bookkeeping: 1 } })
  expect(sendNotification).toHaveBeenCalledTimes(1)
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: {},
    accepted: 1,
    failed: 0,
    failureCategories: { bookkeeping: 1 }
  })
})

test("stored WNS subscriptions remain deliverable after endpoint validation", async () => {
  subscriptions = [{ ...activeSubscription, endpoint: "https://cloud.notify.windows.com/?token=existing-channel" }]
  expect(await delivery.sendToAll(database, { body: "Hello" })).toMatchObject({ accepted: 1, failed: 0 })
  expect(set).not.toHaveBeenCalledWith(expect.objectContaining({ status: "disabled" }))
})

test("unsafe stored endpoints are disabled without contacting a provider", async () => {
  using logs = captureLogs()
  subscriptions = [{ ...activeSubscription, endpoint: "https://127.0.0.1/private" }]
  expect(await delivery.sendToAll(database, { body: "Hello" })).toMatchObject({
    accepted: 0,
    failed: 1,
    failureCategories: { invalidSubscription: 1 }
  })
  expect(sendNotification).not.toHaveBeenCalled()
  expect(set).toHaveBeenCalledWith(
    expect.objectContaining({ status: "disabled", disabledReason: "Stored push subscription failed validation" })
  )
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: {},
    accepted: 0,
    failed: 1,
    failureCategories: { invalidSubscription: 1 }
  })
})

test("invalid stored P-256 points are disabled without contacting a provider", async () => {
  using logs = captureLogs()
  subscriptions = [
    { ...activeSubscription, p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64)]).toString("base64url") }
  ]
  expect(await delivery.sendToAll(database, { body: "Hello" })).toMatchObject({
    accepted: 0,
    failed: 1,
    failureCategories: { invalidSubscription: 1 }
  })
  expect(sendNotification).not.toHaveBeenCalled()
  expect(set).toHaveBeenCalledWith(
    expect.objectContaining({ status: "disabled", disabledReason: "Stored push subscription failed validation" })
  )
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: {},
    accepted: 0,
    failed: 1,
    failureCategories: { invalidSubscription: 1 }
  })
})

test("a provider rejecting an expired subscription reports failure and disables the subscription", async () => {
  using logs = captureLogs()
  subscriptions = [activeSubscription]
  sendNotification.mockRejectedValueOnce(new WebPushError("Gone", 410, {}, "", activeSubscription.endpoint))

  expect(await delivery.sendToAll(database, { body: "Rehearsal moved" })).toEqual({
    success: false,
    error: "deliveryFailed",
    accepted: 0,
    failed: 1,
    failureCategories: { subscriptionGone: 1 }
  })
  expect(set).toHaveBeenCalledWith(
    expect.objectContaining({
      status: "disabled",
      disabledReason: "Push provider returned HTTP 404 or 410"
    })
  )
  expect(logs.error).toHaveBeenCalledWith("push.delivery.failed", {
    statusCodes: { 410: 1 },
    accepted: 0,
    failed: 1,
    failureCategories: { subscriptionGone: 1 }
  })
})
