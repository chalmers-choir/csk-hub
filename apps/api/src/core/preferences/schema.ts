import { locales } from "@csk-hub/shared/core/i18n/locales"
import { z } from "zod"

const preferenceValuesSchema = z.object({
  locale: z.enum(locales).nullable(),
  readReceipts: z.boolean()
})

export type UserPreferences = z.infer<typeof preferenceValuesSchema>

export const userPreferencesDefaults = {
  locale: null,
  readReceipts: true
} satisfies UserPreferences

/**
 * Reads stored preferences into the complete shape expected by callers.
 * Missing fields are merged with the defaults, unknown future fields are ignored, and malformed documents fall back.
 */
export const userPreferencesSchema = preferenceValuesSchema
  .partial()
  .transform((preferences): UserPreferences => ({
    ...userPreferencesDefaults,
    ...preferences
  }))
  .catch(userPreferencesDefaults)

/** No read-time defaults on writes. */
export const userPreferencesUpdateSchema = preferenceValuesSchema.partial().strict()

export type UserPreferencesUpdate = z.infer<typeof userPreferencesUpdateSchema>
