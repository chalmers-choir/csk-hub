import {
  type ActivityEvent,
  type ActivityStreamFrame,
  activityChangeSchema
} from "@csk-hub/shared/core/realtime/events"
import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activityDelivery } from "@/core/db/schema/activity"
import { logger } from "@/core/logging"
import { type ActivitySession, isActivitySessionActive } from "./access"
import { type ActivityBroker, activityStreamKey, type ConnectActivityBroker } from "./broker"
import type { ActivityDeliveryPolicy, Delivery } from "./delivery-access"
import { PUSH_GRACE_MS } from "./outbox"
import { typingSignalSchema, typingStreamKey } from "./typing"
import { resolveActivityCursor } from "./stream-cursor"

const STREAM_HEADERS = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "private, no-store, no-transform",
  "X-Accel-Buffering": "no",
  "X-Content-Type-Options": "nosniff"
}

/** Serializes one documented frame; the frame schemas are the contract for each field. */
function formatFrame(frame: ActivityStreamFrame) {
  const lines = "retry" in frame ? [`retry: ${frame.retry}`] : []
  if ("id" in frame) lines.push(`id: ${frame.id}`)
  lines.push(`event: ${frame.event}`, `data: ${JSON.stringify(frame.data)}`)
  return `${lines.join("\n")}\n\n`
}

function unavailableStream() {
  // A non-200 response can permanently close EventSource. A valid stream followed
  // by EOF preserves its cursor and asks the browser to reconnect after five seconds.
  return new Response(formatFrame({ event: "unavailable", retry: 5_000, data: {} }), { headers: STREAM_HEADERS })
}

/** The User's own deliveries that the stream entries name, by ID. */
async function storedDeliveries(database: Database, userId: string, entries: { message: Record<string, unknown> }[]) {
  const ids = entries.map(({ message }) => String(message.delivery)).filter((id) => /^[\da-f-]{36}$/.test(id))
  if (!ids.length) return new Map<string, Delivery>()
  const rows = await database
    .select()
    .from(activityDelivery)
    .where(and(inArray(activityDelivery.id, ids), eq(activityDelivery.userId, userId)))
  return new Map(rows.map((row) => [row.id, row]))
}

/**
 * Streams only the authenticated User's activity; channel selection never comes from the browser.
 * The caller resolves `identity` from the request's own session. The stream reads on a connection
 * of its own from `connectBroker`. It ends when `signal` aborts (the client left or the host is
 * shutting down) and rotates after four minutes.
 */
export async function streamActivity(
  policy: ActivityDeliveryPolicy,
  {
    database,
    connectBroker,
    identity,
    lastEventId,
    signal
  }: {
    database: Database
    connectBroker: ConnectActivityBroker
    identity: ActivitySession
    lastEventId: string | undefined
    signal: AbortSignal
  }
) {
  let broker: ActivityBroker
  try {
    broker = await connectBroker()
  } catch (error) {
    logger.warn("realtime.stream.unavailable", { err: error })
    return unavailableStream()
  }
  const key = activityStreamKey(identity.userId)
  const typingKey = typingStreamKey(identity.userId)
  let typingCursor: string
  let cursor: string
  let reset: boolean
  try {
    const commands = broker.withCommandOptions({ timeout: 2_000 })
    const [head, tail, typingTail] = await Promise.all([
      commands.xRange(key, "-", "+", { COUNT: 1 }),
      commands.xRevRange(key, "+", "-", { COUNT: 1 }),
      commands.xRevRange(typingKey, "+", "-", { COUNT: 1 })
    ])
    const resolved = resolveActivityCursor(lastEventId ?? null, head?.[0]?.id ?? "0-0", tail?.[0]?.id ?? "0-0")
    typingCursor = typingTail?.[0]?.id ?? "0-0"
    cursor = resolved.cursor
    reset = resolved.reset
  } catch (error) {
    logger.warn("realtime.stream.unavailable", { err: error })
    broker.destroy()
    return unavailableStream()
  }
  const encoder = new TextEncoder()
  let stopped = false
  let stopTimer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    stopped = true
    clearTimeout(stopTimer)
    if (broker.isOpen) broker.destroy()
  }
  // Not Hono's streamSSE: its writes wait for the client, so a slow reader would stall this loop
  // instead of being dropped. See "Why the stream doesn't use Hono's `streamSSE`" in the README.
  const stream = new ReadableStream<Uint8Array>(
    {
      async start(controller) {
        const write = (text: string) => {
          if (!stopped) controller.enqueue(encoder.encode(text))
          if ((controller.desiredSize ?? 0) < -64_000) stop()
        }
        if (signal.aborted) stop()
        signal.addEventListener("abort", stop, { once: true })
        stopTimer = setTimeout(stop, 240_000)
        try {
          write(formatFrame({ event: "ready", retry: 3_000, id: cursor, data: { reset } }))
          while (!stopped) {
            if (!(await isActivitySessionActive(database, identity))) {
              write(formatFrame({ event: "unauthorized", data: {} }))
              break
            }
            const entries = await broker.withCommandOptions({ timeout: 20_000 }).xRead(
              [
                { key, id: cursor },
                { key: typingKey, id: typingCursor }
              ],
              { BLOCK: 15_000, COUNT: 50 }
            )
            if (stopped) break
            if (entries && !(await isActivitySessionActive(database, identity))) {
              write(formatFrame({ event: "unauthorized", data: {} }))
              break
            }
            for (const entry of entries?.find((stream) => stream.name === typingKey)?.messages ?? []) {
              typingCursor = entry.id
              if (typeof entry.message.typing !== "string") continue
              const parsed = typingSignalSchema.safeParse(JSON.parse(entry.message.typing))
              if (!parsed.success) continue
              const { conversationId, userId, expiresAt } = parsed.data
              const expiresInMs = expiresAt - Date.now()
              if (expiresInMs <= 0) continue
              if (await policy.canSeeTyping(database, conversationId, userId, identity.userId)) {
                write(formatFrame({ event: "typing", data: { ...parsed.data, expiresInMs } }))
              }
            }
            const activity = entries?.find((stream) => stream.name === key)?.messages ?? []
            const deliveries = await storedDeliveries(database, identity.userId, activity)
            for (const entry of activity) {
              cursor = entry.id
              const stored = deliveries.get(String(entry.message.delivery))
              // The account was checked with the session above.
              if (!stored || !(await policy.canDeliver(database, stored))) continue
              const delivery = await policy.withContent(database, stored)
              const event: ActivityEvent = {
                ...activityChangeSchema.parse(delivery.change),
                id: delivery.id,
                notify: Boolean(delivery.body && !delivery.acknowledgedAt && !delivery.pushCompletedAt),
                ...(delivery.body
                  ? { notifyUntil: delivery.pushAfter?.getTime() ?? delivery.createdAt.getTime() + PUSH_GRACE_MS }
                  : {}),
                ...(delivery.href ? { href: delivery.href } : {})
              }
              write(formatFrame({ event: "activity", id: cursor, data: event }))
              if (stopped) break
            }
            write(`id: ${cursor}\n: heartbeat\n\n`)
          }
        } catch (error) {
          // The browser reconnects through EventSource. After `stop`, closing the connection causes the error.
          if (!stopped) logger.warn("realtime.stream.interrupted", { err: error })
        } finally {
          signal.removeEventListener("abort", stop)
          stop()
          try {
            controller.close()
          } catch {
            /* Browser cancelled. */
          }
        }
      },
      cancel: stop
    },
    { highWaterMark: 64_000, size: (chunk) => chunk?.byteLength ?? 0 }
  )
  return new Response(stream, { headers: STREAM_HEADERS })
}
