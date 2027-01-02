import type { ActivityChange } from "@csk-hub/shared/core/realtime/events"
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database, Transaction } from "@/core/db"
import { activityDelivery } from "@/core/db/schema/activity"
import { user } from "@/core/db/schema/auth"

/** Leave out `body` when the delivery policy's `withContent` adds it. */
export type ActivityNotification = {
  body?: string
  title?: string
  href?: string
  push?: boolean
  /** A User gets at most one record per key while it is retained, so a repeated request is harmless. */
  deduplicationKey?: string
}
export const PUSH_GRACE_MS = 8_000

/**
 * The caller owns authorization and recipient selection. Pass the feature write's transaction
 * when the activity belongs to that write. With Redis unconfigured, skips the insert.
 * Returns how many rows were inserted. `notification.push: false` queues in-app feedback
 * without push fallback. Never publish to Redis before this transaction commits.
 */
export async function queueActivity(
  database: Database,
  userIds: string[],
  change: ActivityChange,
  notification?: ActivityNotification
) {
  if (!getEnv().REDIS_URL || !userIds.length) return 0
  const inserted = await database
    .insert(activityDelivery)
    .values(
      [...new Set(userIds)].map((userId) => ({
        userId,
        change,
        body: notification?.body,
        title: notification?.title,
        href: notification?.href,
        deduplicationKey: notification?.deduplicationKey,
        pushAfter:
          notification && notification.push !== false
            ? sql`now() + (${PUSH_GRACE_MS} * interval '1 millisecond')`
            : null
      }))
    )
    .onConflictDoNothing({ target: [activityDelivery.userId, activityDelivery.deduplicationKey] })
  return inserted.rowCount ?? 0
}

/**
 * Enqueues a content-free change that waits `delayMs`, unless the User already has the same change
 * waiting. A burst of writes then costs each recipient one delivery rather than one per write.
 */
export async function queueCoalescedActivity(
  tx: Transaction,
  userIds: string[],
  change: ActivityChange,
  delayMs: number
) {
  if (!getEnv().REDIS_URL || !userIds.length) return
  // The worker skips locked rows, so a delivery found here can't go out before this write commits.
  const waiting = await tx
    .select({ userId: activityDelivery.userId })
    .from(activityDelivery)
    .where(
      and(
        inArray(activityDelivery.userId, userIds),
        eq(activityDelivery.change, change),
        isNull(activityDelivery.publishedAt),
        isNull(activityDelivery.leaseUntil)
      )
    )
    .for("share", { skipLocked: true })
  const covered = new Set(waiting.map(({ userId }) => userId))
  const recipients = userIds.filter((userId) => !covered.has(userId))
  if (!recipients.length) return
  const publishAfter = sql`now() + (${delayMs} * interval '1 millisecond')`
  await tx.insert(activityDelivery).values(recipients.map((userId) => ({ userId, change, publishAfter })))
}

/** Enqueues a content-free change for every active User, inside the feature write transaction. */
export async function queuePublicActivity(tx: Transaction, change: ActivityChange) {
  if (!getEnv().REDIS_URL) return
  const users = await tx
    .select({ id: user.id })
    .from(user)
    .where(or(eq(user.banned, false), isNull(user.banned)))
  await queueActivity(
    tx,
    users.map(({ id }) => id),
    change
  )
}
