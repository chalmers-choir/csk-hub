import { applicationOrigin } from "@chalmers-choir/runtime"
import { and, eq, inArray, isNull, or } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { applicationNotificationPreference } from "@/core/db/schema/notifications"
import { logger } from "@/core/logging"
import { queueActivity } from "@/core/realtime/outbox"
import type { NotifyingApplication } from "./notifying-applications"
import type { CategoryChoices } from "./preferences"

export type ApplicationNotification = {
  application: NotifyingApplication
  userIds: string[]
  category: string
  /** Whether Users who never chose get the category: false makes it opt-in. */
  enabledByDefault: boolean
  title: string
  body: string
  path: string
  idempotencyKey: string
}

export type NotifyResult = { ok: true; queued: number } | { ok: false; error: "delivery-unavailable" }

/** The application's page in this Hub's own environment, so staging never links to production. */
function applicationUrl(application: NotifyingApplication, path: string) {
  const { environment } = getEnv().runtime
  return applicationOrigin(application, environment === "test" ? "development" : environment) + path
}

/** The active Users among the recipients who want the category. */
async function listWillingRecipients(
  database: Database,
  { application, userIds, category, enabledByDefault }: ApplicationNotification
) {
  const recipients = await database
    .select({ id: user.id, categories: applicationNotificationPreference.categories })
    .from(user)
    .leftJoin(
      applicationNotificationPreference,
      and(
        eq(applicationNotificationPreference.userId, user.id),
        eq(applicationNotificationPreference.application, application)
      )
    )
    .where(and(inArray(user.id, userIds), or(eq(user.banned, false), isNull(user.banned))))
  const wantsCategory = (categories: CategoryChoices | null) =>
    categories && Object.hasOwn(categories, category) ? categories[category] : enabledByDefault
  return recipients.filter(({ categories }) => wantsCategory(categories)).map(({ id }) => id)
}

/**
 * Queues another application's notification. That application owns who is told, what it says and the
 * choices it has saved for its Users; Hub applies them and delivers.
 */
export async function notifyFromApplication(
  { database, scheduleDelivery }: { database: Database; scheduleDelivery: () => void },
  notification: ApplicationNotification
): Promise<NotifyResult> {
  // The outbox skips its insert without Redis, and the sender must not take that for a delivery.
  if (!getEnv().REDIS_URL) return { ok: false, error: "delivery-unavailable" }
  const { application, category, title, body, path, idempotencyKey } = notification
  const queued = await queueActivity(
    database,
    await listWillingRecipients(database, notification),
    { kind: "notification.created", toast: { title, description: body } },
    {
      title,
      body,
      href: applicationUrl(application, path),
      deduplicationKey: `${application}:${idempotencyKey}`
    }
  )
  if (queued) scheduleDelivery()
  logger.info("application.notification.queued", { application, category, queued })
  return { ok: true, queued }
}
