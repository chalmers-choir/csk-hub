import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { eq, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { userPreferences } from "@/core/db/schema/user-preferences"
import {
  type UserPreferences,
  type UserPreferencesUpdate,
  userPreferencesSchema,
  userPreferencesUpdateSchema
} from "./schema"

/** Missing fields and rows receive defaults; malformed documents resolve to all defaults. */
export async function getUserPreferences(database: Database, userId: string): Promise<UserPreferences> {
  const [record] = await database
    .select({ preferences: userPreferences.preferences })
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1)

  return userPreferencesSchema.parse(record?.preferences)
}

/** The language to write to this address in: the User's saved locale, or the default. */
export async function getEmailLocale(database: Database, email: string): Promise<Locale> {
  const [record] = await database
    .select({ preferences: userPreferences.preferences })
    .from(userPreferences)
    .innerJoin(user, eq(user.id, userPreferences.userId))
    .where(eq(user.email, email.toLowerCase()))
    .limit(1)

  return userPreferencesSchema.parse(record?.preferences).locale ?? defaultLocale
}

/**
 * Atomically merges fields, preserving the omitted ones. A malformed stored document is replaced by
 * the validated update instead of being merged into another invalid value.
 */
export async function updateUserPreferences(
  database: Database,
  userId: string,
  input: UserPreferencesUpdate
): Promise<void> {
  const preferences = userPreferencesUpdateSchema.parse(input)

  await database
    .insert(userPreferences)
    .values({ userId, preferences })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: {
        preferences: sql`CASE
          WHEN jsonb_typeof(${userPreferences.preferences}) = 'object'
            THEN ${userPreferences.preferences} || excluded.preferences
          ELSE excluded.preferences
        END`
      }
    })
}
