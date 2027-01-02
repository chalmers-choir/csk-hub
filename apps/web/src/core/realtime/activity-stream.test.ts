import { describe, expect, mock, test } from "bun:test"
import type { ActivityEvent } from "@csk-hub/shared/core/realtime/events"
import { listenToActivity } from "./activity-stream"

/** An EventSource stand-in the test writes frames into, as the server would. */
function fakeSource() {
  const target = new EventTarget()
  const close = mock(() => {})
  return {
    source: { addEventListener: target.addEventListener.bind(target), close },
    close,
    send: (event: string, data: string) => target.dispatchEvent(new MessageEvent(event, { data }))
  }
}

function listen() {
  const stream = fakeSource()
  const handlers = {
    typing: mock(() => {}),
    activity: mock((_event: ActivityEvent) => {}),
    reset: mock(() => {}),
    unauthorized: mock(() => {})
  }
  const stop = listenToActivity(stream.source, handlers)
  return { ...stream, handlers, stop }
}

const id = "0b7e5e5c-3c8a-4f8e-9c55-1d2b3c4d5e6f"

describe("the activity stream", () => {
  test("expired typing signals never show and fresh ones are separate from notifications", () => {
    const { send, handlers } = listen()
    // This device's clock is an hour fast, so by its own time the signal is long over.
    const event = { conversationId: id, userId: "member", expiresAt: Date.now() - 3_600_000, expiresInMs: 5000 }
    send("typing", JSON.stringify({ ...event, expiresInMs: 0 }))
    send("typing", "malformed")
    send("typing", JSON.stringify(event))
    expect(handlers.typing).toHaveBeenCalledTimes(1)
    expect(handlers.activity).not.toHaveBeenCalled()
  })

  test("passes each delivery on once, even when a reconnect replays it", () => {
    const { send, handlers } = listen()
    const frame = JSON.stringify({ kind: "posts.changed", id, notify: false })
    send("activity", frame)
    send("activity", frame)
    expect(handlers.activity).toHaveBeenCalledTimes(1)
    expect(handlers.activity.mock.calls[0]?.[0]).toEqual({ kind: "posts.changed", id, notify: false })
  })

  test("ignores frames that do not match the contract", () => {
    const { send, handlers } = listen()
    send("activity", "not json")
    send("activity", JSON.stringify({ kind: "something.else", id, notify: false }))
    send("ready", "{")
    expect(handlers.activity).not.toHaveBeenCalled()
    expect(handlers.reset).not.toHaveBeenCalled()
  })

  test("asks for a refresh only when the server could not replay", () => {
    const { send, handlers } = listen()
    send("ready", JSON.stringify({ reset: false }))
    expect(handlers.reset).not.toHaveBeenCalled()
    send("ready", JSON.stringify({ reset: true }))
    expect(handlers.reset).toHaveBeenCalledTimes(1)
  })

  test("closes the stream and reports an ended session", () => {
    const { send, handlers, close } = listen()
    send("unauthorized", "{}")
    expect(close).toHaveBeenCalledTimes(1)
    expect(handlers.unauthorized).toHaveBeenCalledTimes(1)
  })
})
