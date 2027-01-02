import { createRoute, z } from "@hono/zod-openapi"
import {
  createRouter,
  errorResponses,
  forbidden,
  internalError,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember
} from "@/core/http"
import { setPostPin } from "../pin"
import { postAccess } from "./context"
import { postIdParams, PostLocaleSchema } from "./schemas"

const replacement = z.object({ postId: z.uuid(), pinnedAt: z.iso.datetime() })

const pin = createRoute({
  method: "put",
  path: "/posts/{postId}/pin",
  middleware: requireMember,
  operationId: "setPostPin",
  summary: "Pin or unpin a published Post within the actor's CSK or Choir allowance.",
  tags: ["posts"],
  request: {
    params: postIdParams,
    ...jsonBody(
      z.object({
        pinned: z.boolean(),
        locale: PostLocaleSchema.default("sv"),
        replacement: replacement
          .optional()
          .openapi({ description: "The oldest pin the actor explicitly confirmed replacing." })
      })
    )
  },
  responses: {
    204: { description: "Pin state set." },
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
    409: jsonResponse(
      "The scope is full, or the confirmed oldest pin has changed.",
      z
        .object({
          code: z.literal("POST_PIN_LIMIT"),
          replacement: replacement.extend({ title: z.string() }).nullable()
        })
        .openapi("PostPinLimit")
    ),
    500: errorResponses[500]
  }
})

export const postPinRouter = createRouter().openapi(pin, async (c) => {
  const result = await setPostPin(
    postAccess(c.var.services.database, c.var.actor),
    c.req.valid("param").postId,
    c.req.valid("json")
  )
  if (result.status === "unauthorized") return forbidden(c)
  if (result.status === "unavailable") return notFound(c)
  if (result.status === "limit") return c.json({ code: "POST_PIN_LIMIT", replacement: result.replacement }, 409)
  if (result.status === "failed") return internalError(c)
  c.var.services.scheduleDelivery()
  return c.body(null, 204)
})
