import { afterEach, describe, expect, mock, test } from "bun:test"
import { activityStreamKey } from "./broker"
import type { ActivityDeliveryPolicy } from "./delivery-access"

mock.module("./access", () => ({
  isActivitySessionActive: async () => true
}))
mock.module("./delivery-access", () => ({
  isDeliveryAllowed: async () => true
}))
const connect = mock()
const { streamActivity } = await import("./stream")
const policy: ActivityDeliveryPolicy = {
  canSeeTyping: async () => true,
  canDeliver: async () => true,
  isAlreadyOpened: async () => false,
  withContent: async (_, delivery) => delivery
}
afterEach(() => connect.mockReset())

/** Proxies must neither buffer, cache nor transform the stream (see the realtime README). */
function expectStreamHeaders(response: Response) {
  expect(response.headers.get("content-type")).toBe("text/event-stream")
  expect(response.headers.get("cache-control")).toBe("private, no-store, no-transform")
  expect(response.headers.get("x-accel-buffering")).toBe("no")
}

async function expectReconnectResponse() {
  const response = await streamActivity(policy, {
    database: {} as never,
    connectBroker: connect,
    identity: { userId: "recipient", sessionId: "session" },
    lastEventId: undefined,
    signal: new AbortController().signal
  })
  expect(response.status).toBe(200)
  expectStreamHeaders(response)
  expect(await response.text()).toBe("retry: 5000\nevent: unavailable\ndata: {}\n\n")
}

describe("Redis outage during SSE establishment", () => {
  test("connection failure produces a reconnectable stream", async () => {
    connect.mockRejectedValueOnce(new Error("Redis unavailable"))
    await expectReconnectResponse()
  })

  test("failure reading the initial cursor closes Redis and remains reconnectable", async () => {
    const destroy = mock()
    connect.mockResolvedValueOnce({
      withCommandOptions: () => ({
        xRange: async () => [],
        xRevRange: async () => {
          throw new Error("Connection lost")
        }
      }),
      destroy
    })
    await expectReconnectResponse()
    expect(destroy).toHaveBeenCalledTimes(1)
  })
})

describe("a reader that stops reading", () => {
  test("is disconnected once about 64 KB of frames wait for it", async () => {
    const delivery = {
      id: "00000000-0000-4000-8000-000000000001",
      userId: "recipient",
      change: { kind: "posts.changed", toast: { title: "Post", description: "x".repeat(1_000) } },
      body: null,
      href: null
    }
    const database = { select: () => ({ from: () => ({ where: async () => [delivery] }) }) }
    const batchSize = 50
    const batchLimit = 10
    let sequence = 0
    const xRead = mock(async () => {
      // Reads resolve at once, so an endless feed would starve the test's timeout if the cutoff broke.
      if (sequence >= batchSize * batchLimit) throw new Error("The reader was never disconnected")
      return [
        {
          name: activityStreamKey("recipient"),
          messages: Array.from({ length: batchSize }, () => ({
            id: `${++sequence}-0`,
            message: { delivery: delivery.id }
          }))
        }
      ]
    })
    let open = true
    const { promise: destroyed, resolve: destroy } = Promise.withResolvers<void>()
    connect.mockResolvedValueOnce({
      withCommandOptions: () => ({ xRange: async () => [], xRevRange: async () => [], xRead }),
      get isOpen() {
        return open
      },
      destroy: () => {
        open = false
        destroy()
      }
    })

    const response = await streamActivity(policy, {
      database: database as never,
      connectBroker: connect,
      identity: { userId: "recipient", sessionId: "session" },
      lastEventId: undefined,
      signal: new AbortController().signal
    })
    expectStreamHeaders(response)
    await destroyed
    const reads = xRead.mock.calls.length
    expect(reads).toBeLessThan(batchLimit)
    const body = await response.text()

    expect(body.startsWith("retry: 3000\nid: 0-0\nevent: ready\n")).toBe(true)
    expect(body.length).toBeGreaterThan(128_000)
    expect(body.length).toBeLessThan(200_000)
    expect(xRead.mock.calls.length).toBe(reads)
  })
})
