import { and, eq, isNull, or, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { applicationNotificationPreference } from "@/core/db/schema/notifications"
import type { NotifyingApplication } from "./notifying-applications"

/** Whether a User wants each category. A category they never chose is absent. */
export type CategoryChoices = Record<string, boolean>

type Owner = { application: NotifyingApplication; userId: string }

async function isActiveUser(database: Database, userId: string) {
  const [active] = await database
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.id, userId), or(eq(user.banned, false), isNull(user.banned))))
  return Boolean(active)
}

/** Null for an unknown or deactivated User. */
export async function readNotificationChoices(
  database: Database,
  { application, userId }: Owner
): Promise<CategoryChoices | null> {
  if (!(await isActiveUser(database, userId))) return null
  const [stored] = await database
    .select({ categories: applicationNotificationPreference.categories })
    .from(applicationNotificationPreference)
    .where(
      and(
        eq(applicationNotificationPreference.userId, userId),
        eq(applicationNotificationPreference.application, application)
      )
    )
  return stored?.categories ?? {}
}

/** Replaces all the User's choices for the application. False for an unknown or deactivated User. */
export async function saveNotificationChoices(
  database: Database,
  { application, userId, categories }: Owner & { categories: CategoryChoices }
) {
  if (!(await isActiveUser(database, userId))) return false
  await database
    .insert(applicationNotificationPreference)
    .values({ userId, application, categories })
    .onConflictDoUpdate({
      target: [applicationNotificationPreference.userId, applicationNotificationPreference.application],
      set: { categories, updatedAt: sql`now()` }
    })
  return true
}
