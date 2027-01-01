import {
  type Typing,
  typingSchema,
  type ActivityEvent,
  activityEventSchema,
  activityReadySchema
} from "@csk-hub/shared/core/realtime/events"

/** What the stream tells the app, each frame validated against the contract's schemas. */
export type ActivityStreamHandlers = {
  /** A change, once per delivery even when a reconnect replays it. */
  typing?: (event: Typing) => void
  activity: (event: ActivityEvent) => void
  /** The server could not replay what this client missed: every cached read may be stale. */
  reset: () => void
  /** The session ended or the account changed status. The stream is already closed. */
  unauthorized: () => void
}

/** An EventSource, or anything that dispatches its named frames as message events. */
type Source = { addEventListener(type: string, listener: (event: Event) => void): void; close(): void }

/** How many delivery IDs are remembered to drop replayed duplicates. */
const REMEMBERED = 2_000

/**
 * Reads `GET /api/realtime/events` frames (`ActivityStreamFrame` in the contract) from an
 * EventSource. Malformed frames are ignored. EventSource itself reconnects with `Last-Event-ID`;
 * an `unavailable` frame needs nothing here. Returns a function that closes the stream.
 */
export function listenToActivity(source: Source, handlers: ActivityStreamHandlers): () => void {
  const seen = new Set<string>()
  const parse = (message: Event) => {
    try {
      return JSON.parse((message as MessageEvent<string>).data) as unknown
    } catch {
      return undefined
    }
  }
  source.addEventListener("typing", (message) => {
    const parsed = typingSchema.safeParse(parse(message))
    if (parsed.success && parsed.data.expiresAt > Date.now()) handlers.typing?.(parsed.data)
  })
  source.addEventListener("activity", (message) => {
    const parsed = activityEventSchema.safeParse(parse(message))
    if (!parsed.success || seen.has(parsed.data.id)) return
    seen.add(parsed.data.id)
    if (seen.size > REMEMBERED) seen.delete(seen.values().next().value ?? "")
    handlers.activity(parsed.data)
  })
  source.addEventListener("ready", (message) => {
    const parsed = activityReadySchema.safeParse(parse(message))
    if (parsed.success && parsed.data.reset) handlers.reset()
  })
  source.addEventListener("unauthorized", () => {
    source.close()
    handlers.unauthorized()
  })
  return () => source.close()
}
