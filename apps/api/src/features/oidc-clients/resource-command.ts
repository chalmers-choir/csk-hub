import { z } from "@hono/zod-openapi"

const httpsOrigin = z
  .string()
  .max(512)
  .refine((value) => {
    const url = URL.parse(value)
    return url?.protocol === "https:" && url.origin === value
  })

export const resourceDetails = z.object({
  name: z.string().trim().min(1).max(120),
  identifier: httpsOrigin,
  scopes: z
    .array(
      z
        .string()
        .regex(/^(api:|user:(member|admin)\.)[a-zA-Z0-9:._-]+$/)
        .max(128)
    )
    .min(1)
    .max(100)
})

/** The commands an Admin gives about the APIs that tokens can be issued for. */
export const resourceCommand = z.discriminatedUnion("action", [
  resourceDetails.extend({ action: z.literal("registerResource") }),
  resourceDetails.extend({ action: z.literal("editResource") }),
  z.object({
    action: z.literal("changeResourceOrigin"),
    resourceId: z.string().min(1),
    identifier: httpsOrigin,
    newIdentifier: httpsOrigin
  }),
  z.object({ action: z.literal("toggleResource"), identifier: z.string(), disabled: z.boolean() })
])

export type ResourceCommand = z.infer<typeof resourceCommand>
