import { z } from "zod"
export const VISIBILITY_CHOIRS = ["MK", "DK", "KK"] as const
export const visibilitySchema = z
  .object({
    csk: z.boolean(),
    choirs: z.array(z.enum(VISIBILITY_CHOIRS)).max(3),
    active: z.boolean(),
    passive: z.boolean(),
    former: z.boolean()
  })
  .refine((v) => !(v.active && v.former && !v.passive))

export type Visibility = z.infer<typeof visibilitySchema>
