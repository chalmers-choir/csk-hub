import { z } from "zod"

const translationKeySchema = z.enum([
  "newMessage",
  "newPost",
  "notification",
  "groupMessage",
  "registrationConfirmed",
  "registrationRemoved"
])
type TranslationKey = z.infer<typeof translationKeySchema>

/** Serializable toast text, resolved in the viewing browser's locale. Values may contain translated fallbacks. */
export type ActivityToastText = string | { key: TranslationKey; values?: Record<string, ActivityToastText> }

export const activityToastTextSchema: z.ZodType<ActivityToastText> = z
  .lazy(() =>
    z.union([
      z.string(),
      z.object({ key: translationKeySchema, values: z.record(z.string(), activityToastTextSchema).optional() })
    ])
  )
  .meta({
    // Recursive, so the contract needs it as a named component.
    id: "ActivityToastText",
    description: "Literal text, or a translation key with values that are toast text themselves."
  })

/** Literal user content is never interpreted as a translation key. */
export function resolveActivityToastText(
  text: ActivityToastText,
  translate: (key: TranslationKey, values?: Record<string, string>) => string
): string {
  if (typeof text === "string") return text
  const values = text.values
    ? Object.fromEntries(
        Object.entries(text.values).map(([key, value]) => [key, resolveActivityToastText(value, translate)])
      )
    : undefined
  return translate(text.key, values)
}
