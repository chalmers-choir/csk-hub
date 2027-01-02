import { z } from "zod"
import { activityToastTextSchema } from "./toast-text"

export const activityChangeSchema = z.object({
  kind: z.enum([
    "message.created",
    "conversation.changed",
    "conversation.receipts.changed",
    "unread.changed",
    "posts.changed",
    "posts.unread.changed",
    "events.changed",
    "events.registrations.changed",
    "discussion.changed",
    "notification.created"
  ]),
  conversationId: z.uuid().optional(),
  sequence: z.number().int().positive().optional(),
  /** The one Event that changed. Without it, any of them may have. */
  eventId: z.uuid().optional(),
  /** The Post or Event whose Comments or Reactions changed. */
  discussion: z.object({ kind: z.enum(["posts", "events"]), parentId: z.uuid() }).optional(),
  /** The browser tab that made the change. It has already applied it, so it needs no refresh. */
  sourceTab: z.uuid().optional(),
  toast: z.object({ title: activityToastTextSchema, description: z.string().optional() }).optional()
})

/** The request header by which a tab names itself as a change's `sourceTab`. */
export const TAB_HEADER = "X-Hub-Tab"

export type ActivityChange = z.infer<typeof activityChangeSchema>

export const activityEventSchema = activityChangeSchema.extend({
  id: z.uuid(),
  notify: z.boolean(),
  notifyUntil: z.number().optional(),
  href: z.string().optional()
})

export const TYPING_INTERVAL_MS = 3000
export const TYPING_LIFETIME_MS = 6000
export const typingSchema = z.object({
  conversationId: z.uuid(),
  userId: z.string(),
  /** On the server's clock, to compare with when a Message was sent. */
  expiresAt: z.number().int(),
  /** Time left when the frame was sent, so a device whose clock is wrong still hides the signal on time. */
  expiresInMs: z.number().int()
})
export type Typing = z.infer<typeof typingSchema>

export const activityReadySchema = z.object({ reset: z.boolean() })

export type ActivityEvent = z.infer<typeof activityEventSchema>

/**
 * Every server-sent event `GET /api/realtime/events` writes. Between frames the stream also sends
 * `: heartbeat` comments carrying the current `id`, at most every 15 seconds.
 */
export const activityStreamFrameSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("ready"), retry: z.literal(3_000), id: z.string(), data: activityReadySchema }),
  z.object({ event: z.literal("typing"), data: typingSchema }),
  z.object({ event: z.literal("activity"), id: z.string(), data: activityEventSchema }),
  z.object({ event: z.literal("unauthorized"), data: z.object({}) }),
  z.object({ event: z.literal("unavailable"), retry: z.literal(5_000), data: z.object({}) })
])

export type ActivityStreamFrame = z.infer<typeof activityStreamFrameSchema>

/** Redis cursors are opaque to callers; accept only bounded stream IDs from browsers. */
export function isStreamCursor(value: string | null): value is string {
  return value !== null && /^\d{1,20}-\d{1,20}$/.test(value)
}
