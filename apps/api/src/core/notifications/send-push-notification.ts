import https from "node:https"
import { app } from "@csk-hub/shared/core/config/app"
import { parseApplicationUrl, parseSafeInternalPath } from "@csk-hub/shared/core/navigation/navigation-utils"
import { and, eq, getTableColumns, inArray, isNull, or, type SQL, sql } from "drizzle-orm"
import * as webpush from "web-push"
import { getEnv } from "@/core/config/env"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { pushSubscription } from "@/core/db/schema/notifications"
import { logger } from "@/core/logging"
import { InvalidNotificationSubscriptionError, parseNotificationSubscription } from "./subscription-validation"
import type {
  NotificationDeliveryDiagnostics,
  NotificationDeliveryFailureCategory,
  NotificationDeliveryResult,
  PushNotification
} from "./types"

const DEFAULT_CONCURRENCY = 5
const SOCKET_IDLE_TIMEOUT_MS = 7_000
const REQUEST_DEADLINE_MS = 10_000
const BOOKKEEPING_DEADLINE_MS = 2_000

class PushDeliveryDeadlineError extends Error {
  constructor() {
    super("Push delivery deadline exceeded")
    this.name = "PushDeliveryDeadlineError"
  }
}

type StoredSubscription = typeof pushSubscription.$inferSelect

async function withDeadline(operation: Promise<unknown>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new PushDeliveryDeadlineError()), timeoutMs)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}

function failureCategory(error: unknown): NotificationDeliveryFailureCategory {
  if (error instanceof InvalidNotificationSubscriptionError) return "invalidSubscription"
  if (error instanceof PushDeliveryDeadlineError || (error instanceof Error && error.message === "Socket timeout"))
    return "timeout"
  const statusCode = error instanceof webpush.WebPushError ? error.statusCode : undefined
  if (statusCode === 404 || statusCode === 410) return "subscriptionGone"
  return statusCode === undefined ? "transport" : "providerRejected"
}

async function deliverOne(database: Database, stored: StoredSubscription, payload: string) {
  const agent = new https.Agent({ keepAlive: false })
  let category: NotificationDeliveryFailureCategory | undefined
  let statusCode: number | undefined
  try {
    const subscription = parseNotificationSubscription({
      endpoint: stored.endpoint,
      keys: { p256dh: stored.p256dh, auth: stored.auth }
    })
    await withDeadline(
      webpush.sendNotification({ endpoint: subscription.endpoint, keys: subscription.keys }, payload, {
        timeout: SOCKET_IDLE_TIMEOUT_MS,
        agent,
        vapidDetails: {
          subject: `mailto:${getEnv().CONTACT_EMAIL}`,
          publicKey: getEnv().VAPID_PUBLIC_KEY,
          privateKey: getEnv().VAPID_PRIVATE_KEY
        }
      }),
      REQUEST_DEADLINE_MS
    )
  } catch (error) {
    category = failureCategory(error)
    statusCode = error instanceof webpush.WebPushError ? error.statusCode : undefined
  } finally {
    // Closing this attempt's sockets cancels transport when the overall deadline expires.
    agent.destroy()
  }

  let bookkeepingFailed = false
  try {
    const update = category === undefined ? recordSuccess(database, stored) : recordFailure(database, stored, category)
    await withDeadline(update, BOOKKEEPING_DEADLINE_MS)
  } catch {
    bookkeepingFailed = true
  }
  return { accepted: category === undefined, category, statusCode, bookkeepingFailed }
}

/** A notification may only lead into Hub, as a normalized path, or into another CSK application. */
function toPayload({ title, body, url, tag }: PushNotification) {
  const target = parseSafeInternalPath(url) ?? parseApplicationUrl(url)
  if (url !== undefined && target === undefined) {
    throw new Error(`A push notification url must be a path in Hub or a CSK application's URL, not ${url}`)
  }
  return JSON.stringify({ title: title || app.name, body, url: target, tag })
}

async function sendToSubscriptions(
  database: Database,
  subscriptions: StoredSubscription[],
  notification: PushNotification
): Promise<NotificationDeliveryResult> {
  const payload = toPayload(notification)
  if (!getEnv().VAPID_PRIVATE_KEY || !getEnv().VAPID_PUBLIC_KEY || subscriptions.length === 0) {
    return { success: false, error: "noActiveSubscriptions", accepted: 0, failed: 0, failureCategories: {} }
  }
  let nextIndex = 0
  let accepted = 0
  let failed = 0
  const failureCategories: NotificationDeliveryDiagnostics["failureCategories"] = {}
  /** How many times a push provider answered with each error status. */
  const statusCodes: Record<number, number> = {}
  const countFailure = (category: NotificationDeliveryFailureCategory) => {
    failureCategories[category] = (failureCategories[category] ?? 0) + 1
  }
  await Promise.all(
    Array.from({ length: Math.min(DEFAULT_CONCURRENCY, subscriptions.length) }, async () => {
      while (nextIndex < subscriptions.length) {
        const index = nextIndex++
        let stored = subscriptions[index]
        // A User can be deactivated or a device rebound while waiting for a provider slot.
        if (index >= DEFAULT_CONCURRENCY) {
          const [current] = await listDeliverySubscriptions(
            database,
            and(eq(pushSubscription.id, stored.id), eq(pushSubscription.userId, stored.userId))
          )
          if (!current) continue
          stored = current
        }
        const attempt = await deliverOne(database, stored, payload)
        if (attempt.accepted) accepted += 1
        else failed += 1
        if (attempt.category) countFailure(attempt.category)
        if (attempt.statusCode) statusCodes[attempt.statusCode] = (statusCodes[attempt.statusCode] ?? 0) + 1
        if (attempt.bookkeepingFailed) countFailure("bookkeeping")
      }
    })
  )
  const diagnostics = { accepted, failed, failureCategories }
  if (!accepted && !failed) return { success: false, error: "noActiveSubscriptions", ...diagnostics }
  if (Object.keys(failureCategories).length > 0) logger.error("push.delivery.failed", { ...diagnostics, statusCodes })
  return accepted > 0 ? { success: true, ...diagnostics } : { success: false, error: "deliveryFailed", ...diagnostics }
}

async function recordFailure(
  database: Database,
  stored: StoredSubscription,
  category: NotificationDeliveryFailureCategory
) {
  const disabledReasons: Partial<Record<NotificationDeliveryFailureCategory, string>> = {
    invalidSubscription: "Stored push subscription failed validation",
    subscriptionGone: "Push provider returned HTTP 404 or 410"
  }
  const disabledReason = disabledReasons[category]
  const now = new Date()

  await database
    .update(pushSubscription)
    .set({
      lastFailureAt: now,
      failureCount: sql`${pushSubscription.failureCount} + 1`,
      updatedAt: now,
      // Other failures leave the status alone: an overlapping send may have disabled the subscription.
      ...(disabledReason && { status: "disabled", disabledAt: now, disabledReason })
    })
    .where(eq(pushSubscription.id, stored.id))
}

async function recordSuccess(database: Database, stored: StoredSubscription) {
  const now = new Date()
  await database
    .update(pushSubscription)
    .set({ lastSuccessAt: now, lastSeenAt: now, failureCount: 0, updatedAt: now })
    .where(eq(pushSubscription.id, stored.id))
}

export async function sendToUser(database: Database, userId: string, notification: PushNotification) {
  return sendToUsers(database, [userId], notification)
}

/**
 * Delivers a notification to active subscriptions for the selected Users.
 * A successful result means at least one subscription accepted the delivery.
 */
export async function sendToUsers(
  database: Database,
  userIds: string[],
  notification: PushNotification
): Promise<NotificationDeliveryResult> {
  if (userIds.length === 0) {
    return { success: false, error: "noRecipients", accepted: 0, failed: 0, failureCategories: {} }
  }
  return sendToSubscriptions(
    database,
    await listDeliverySubscriptions(database, inArray(user.id, userIds)),
    notification
  )
}

export async function sendToAll(database: Database, notification: PushNotification) {
  return sendToSubscriptions(database, await listDeliverySubscriptions(database), notification)
}

function listDeliverySubscriptions(database: Database, filter?: SQL) {
  return database
    .select(getTableColumns(pushSubscription))
    .from(pushSubscription)
    .innerJoin(user, eq(user.id, pushSubscription.userId))
    .where(and(eq(pushSubscription.status, "active"), or(eq(user.banned, false), isNull(user.banned)), filter))
}
