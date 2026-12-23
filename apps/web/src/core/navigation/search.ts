import { z } from "zod"

/**
 * A query-string parameter for a route's `validateSearch`. The router parses every value as text,
 * and a repeated key as a list (`parseSearch` in `app/AppRouter.tsx`). A value the schema rejects,
 * or a repeated key, is ignored, so a malformed address still opens the page.
 */
export function searchParam<T extends z.ZodType>(schema: T) {
  return schema.optional().catch(undefined)
}

/** As `searchParam`, but a repeated key keeps its first value. */
export function firstSearchParam<T extends z.ZodType>(schema: T) {
  return searchParam(z.preprocess((value: z.input<T>) => (Array.isArray(value) ? value[0] : value), schema))
}
