import { and, eq, isNull, lt, lte, or, type SQL, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activityDelivery } from "@/core/db/schema/activity"
import { logger } from "@/core/logging"
import { sendToUser } from "@/core/notifications"
import { type ActivityBroker, publishActivity } from "./broker"
import {
  type ActivityDeliveryDeps,
  type ActivityDeliveryPolicy,
  type Delivery,
  isDeliveryAllowed
} from "./delivery-access"

const DISPATCH_CONCURRENCY = 5

/**
 * Claims a delivery may take before a failing Web Push gives up. Retries back off from one second
 * to a minute, so the bound is reached about seven minutes after the first attempt.
 */
export const MAX_DELIVERY_ATTEMPTS = 12

async function claimDeliveries(database: Database, limit: number) {
  const now = sql`now()`
  const candidates = database
    .select({ id: activityDelivery.id })
    .from(activityDelivery)
    .where(
      and(
        or(isNull(activityDelivery.leaseUntil), lt(activityDelivery.leaseUntil, now)),
        or(
          and(isNull(activityDelivery.publishedAt), lte(activityDelivery.publishAfter, now)),
          and(
            isNull(activityDelivery.pushCompletedAt),
            isNull(activityDelivery.acknowledgedAt),
            lte(activityDelivery.pushAfter, now)
          )
        )
      )
    )
    .orderBy(
      sql`case when ${activityDelivery.change}->>'conversationId' is not null then 0 else 1 end`,
      activityDelivery.createdAt
    )
    .limit(limit)
    .for("update", { skipLocked: true })
  return (
    database
      .update(activityDelivery)
      .set({
        leaseToken: crypto.randomUUID(),
        leaseUntil: sql`now() + interval '90 seconds'`,
        attempts: sql`${activityDelivery.attempts} + 1`
      })
      // An array is computed once. With `in`, PostgreSQL may rerun the subquery and claim more than the limit.
      .where(sql`${activityDelivery.id} = any(array(${candidates}))`)
      .returning()
  )
}

async function dispatchOne(
  database: Database,
  policy: ActivityDeliveryPolicy,
  delivery: Delivery,
  publish: (userId: string, deliveryId: string) => Promise<void>
) {
  const owned = and(eq(activityDelivery.id, delivery.id), eq(activityDelivery.leaseToken, delivery.leaseToken ?? ""))
  const updates: {
    [K in keyof typeof activityDelivery.$inferInsert]?: (typeof activityDelivery.$inferInsert)[K] | SQL
  } = { leaseUntil: null, leaseToken: null }
  const retryMs = Math.min(60_000, 1_000 * 2 ** Math.min(delivery.attempts, 6))
  const retryAt = sql`now() + (${retryMs} * interval '1 millisecond')`
  try {
    if (!(await isDeliveryAllowed(database, policy, delivery))) {
      updates.publishedAt = sql`now()`
      updates.pushCompletedAt = sql`now()`
      return
    }
    if (!delivery.publishedAt) {
      try {
        await publish(delivery.userId, delivery.id)
        updates.publishedAt = sql`now()`
      } catch (error) {
        updates.publishAfter = retryAt
        logger.warn("realtime.publish.retry", { deliveryId: delivery.id, err: error })
      }
    }
    if (delivery.pushAfter && !delivery.pushCompletedAt) {
      // Re-read acknowledgement after publishing: a foreground browser may have handled it.
      const [current] = await database
        .select()
        .from(activityDelivery)
        .where(and(owned, lte(activityDelivery.pushAfter, sql`now()`)))
      if (!current) return
      if (
        current.acknowledgedAt ||
        (await policy.isAlreadyOpened(database, current)) ||
        !(await isDeliveryAllowed(database, policy, current))
      ) {
        updates.pushCompletedAt = sql`now()`
        return
      }
      const { body } = await policy.withContent(database, current)
      if (body) {
        const result = await sendToUser(database, current.userId, {
          title: current.title ?? undefined,
          body,
          url: current.href ?? undefined,
          tag: current.id
        })
        if (result.success || result.error === "noActiveSubscriptions") updates.pushCompletedAt = sql`now()`
        else if (delivery.attempts >= MAX_DELIVERY_ATTEMPTS) {
          updates.pushCompletedAt = sql`now()`
          logger.error("realtime.push.abandoned", { deliveryId: delivery.id, attempts: delivery.attempts })
        } else {
          updates.pushAfter = retryAt
          logger.warn("realtime.push.retry", { deliveryId: delivery.id, attempts: delivery.attempts })
        }
      } else {
        updates.pushCompletedAt = sql`now()`
      }
    }
  } catch (error) {
    updates.publishAfter = retryAt
    if (delivery.pushAfter && delivery.attempts >= MAX_DELIVERY_ATTEMPTS) {
      updates.pushCompletedAt = sql`now()`
      logger.error("realtime.push.abandoned", { deliveryId: delivery.id, attempts: delivery.attempts })
    } else if (delivery.pushAfter) updates.pushAfter = retryAt
    logger.error("realtime.delivery.retry", { deliveryId: delivery.id, err: error })
  } finally {
    await database.update(activityDelivery).set(updates).where(owned)
  }
}

/**
 * Claims concurrent waves atomically, prioritizing Conversation changes; abort finishes only the
 * current wave. Opens one broker connection for the dispatch, when it first publishes.
 */
export async function dispatchActivity(
  { database, policy, connectBroker }: ActivityDeliveryDeps,
  signal?: AbortSignal
) {
  let processed = 0
  let broker: Promise<ActivityBroker> | undefined
  const deadline = Date.now() + 20_000
  try {
    while (!signal?.aborted && processed < 50 && Date.now() < deadline) {
      const deliveries = await claimDeliveries(database, Math.min(DISPATCH_CONCURRENCY, 50 - processed))
      if (!deliveries.length) break
      const attempts = await Promise.allSettled(
        deliveries.map((delivery) =>
          dispatchOne(database, policy, delivery, async (userId, deliveryId) => {
            broker ??= connectBroker()
            await publishActivity(await broker, userId, deliveryId)
          })
        )
      )
      const failure = attempts.find((attempt) => attempt.status === "rejected")
      if (failure?.status === "rejected") throw failure.reason
      processed += deliveries.length
    }
  } finally {
    const connection = await broker?.catch(() => undefined)
    if (connection?.isOpen) connection.destroy()
  }
  return { processed }
}

/**
 * Milliseconds until the next publication, push, or abandoned lease is eligible, measured
 * against the database clock. Null means no work remains. Acknowledged push is not pending.
 */
export async function nextActivityDelay(database: Database): Promise<number | null> {
  const [row] = await database
    .select({
      delay: sql<number | null>`extract(epoch from (min(greatest(
      coalesce(${activityDelivery.leaseUntil}, now()),
      least(
        case when ${activityDelivery.publishedAt} is null then ${activityDelivery.publishAfter} end,
        case when ${activityDelivery.pushCompletedAt} is null and ${activityDelivery.acknowledgedAt} is null
          then ${activityDelivery.pushAfter} end
      )
    )) - now())) * 1000`
    })
    .from(activityDelivery)
    .where(
      or(
        isNull(activityDelivery.publishedAt),
        and(
          isNull(activityDelivery.pushCompletedAt),
          isNull(activityDelivery.acknowledgedAt),
          sql`${activityDelivery.pushAfter} is not null`
        )
      )
    )
  return row?.delay === null || row?.delay === undefined ? null : Math.max(0, Number(row.delay))
}

/** Records still awaiting publication or a due push, and how long the oldest has waited. */
export async function pendingActivityStats(database: Database) {
  const result = await database.execute<{ pending: number; oldest_age_ms: number | null }>(sql`select
    count(*)::int as pending,
    extract(epoch from now() - min(${activityDelivery.createdAt})) * 1000 as oldest_age_ms
    from ${activityDelivery}
    where ${activityDelivery.publishedAt} is null or (${activityDelivery.pushAfter} is not null
      and ${activityDelivery.pushCompletedAt} is null and ${activityDelivery.acknowledgedAt} is null)`)
  const row = result.rows[0]
  return { pending: Number(row?.pending ?? 0), oldestAgeMs: Math.max(0, Number(row?.oldest_age_ms ?? 0)) }
}

/** Removes deliveries older than seven days and reports expired unfinished work. */
export async function pruneActivity(database: Database) {
  const result = await database.execute<{ removed: number; unfinished: number }>(sql`with expired as (
    delete from ${activityDelivery} where ${activityDelivery.createdAt} < now() - interval '7 days'
    returning published_at, push_after, push_completed_at, acknowledged_at
  ) select count(*)::int as removed, count(*) filter (where published_at is null or
    (push_after is not null and push_completed_at is null and acknowledged_at is null))::int as unfinished
    from expired`)
  const removed = Number(result.rows[0]?.removed ?? 0)
  const unfinished = Number(result.rows[0]?.unfinished ?? 0)
  if (unfinished) logger.warn("realtime.delivery.expired", { count: unfinished })
  if (removed) logger.info("realtime.retention.pruned", { count: removed })
}
