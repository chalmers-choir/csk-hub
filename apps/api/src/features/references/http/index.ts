import { locales } from "@csk-hub/shared/core/i18n/locales"
import { EVENT_TYPES } from "@csk-hub/shared/features/events/model"
import { memberId } from "@csk-hub/shared/features/references"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonBody, jsonResponse, requireMember } from "@/core/http"
import { resolveReferences } from "../resolve"

const resolveReferencesRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/references/resolve",
  operationId: "resolveReferences",
  summary: "Reads up to 50 references visible to the viewer, omitting unavailable items.",
  tags: ["references"],
  request: jsonBody(
    z
      .object({
        posts: z.array(z.uuid()).max(50),
        events: z.array(z.uuid()).max(50),
        members: z.array(memberId).max(50),
        locale: z.enum(locales).default("sv")
      })
      .refine(({ posts, events, members }) => posts.length + events.length + members.length <= 50)
  ),
  responses: {
    200: jsonResponse(
      "Visible references.",
      z
        .object({
          posts: z.array(
            z.object({
              id: z.uuid(),
              title: z.string(),
              locale: z.enum(locales),
              originalLocale: z.enum(locales),
              publishedAt: z.iso.datetime()
            })
          ),
          events: z.array(
            z.object({
              id: z.uuid(),
              title: z.string(),
              startsAt: z.iso.datetime(),
              allDay: z.boolean(),
              type: z.enum(EVENT_TYPES),
              status: z.enum(["Published", "Cancelled"])
            })
          ),
          members: z.array(z.object({ id: z.string(), name: z.string(), username: z.string().nullable() }))
        })
        .openapi("VisibleReferences")
    ),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

export const referencesRouter = createRouter().openapi(resolveReferencesRoute, async (c) =>
  c.json(
    await resolveReferences(
      c.var.services.database,
      c.var.actor.userId,
      c.req.valid("json"),
      c.req.valid("json").locale
    ),
    200
  )
)
