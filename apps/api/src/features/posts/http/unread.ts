import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, instant, jsonResponse, requireMember } from "@/core/http"
import { getUnreadState, markPostRead } from "../unread/service"
import { postIdParams } from "./schemas"

const PostUnreadSchema = z
  .object({
    count: z.int().openapi({ description: "Published Posts from the last 30 days the User has not opened." }),
    nextChangeAt: instant()
      .nullable()
      .openapi({ description: "When the count next changes without a write: a publication or a 30-day expiry." })
  })
  .openapi("PostUnread")

const getPostUnreadRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/posts/unread",
  operationId: "getPostUnread",
  summary: "The caller's unread Post count and when it next changes by itself.",
  tags: ["posts"],
  responses: { 200: jsonResponse("Unread state.", PostUnreadSchema), 401: errorResponses[401] }
})

const markPostReadRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/posts/{postId}/read",
  operationId: "markPostRead",
  summary: "Records that the caller opened a published Post. Idempotent.",
  tags: ["posts"],
  request: { params: postIdParams },
  responses: {
    200: jsonResponse(
      "Whether this was the first time, so a client can skip refreshing unchanged badges.",
      z.object({ changed: z.boolean() }).openapi("PostReadResult")
    ),
    401: errorResponses[401]
  }
})

/** The caller's unread Post count, and marking a Post read. */
export const postUnreadRouter = createRouter()
  .openapi(getPostUnreadRoute, async (c) => {
    const { count, nextChangeAt } = await getUnreadState(c.var.services.database, c.var.actor.userId)
    return c.json({ count, nextChangeAt: nextChangeAt?.toISOString() ?? null }, 200)
  })
  .openapi(markPostReadRoute, async (c) => {
    const changed = await markPostRead(c.var.services.database, {
      userId: c.var.actor.userId,
      postId: c.req.valid("param").postId
    })
    if (changed) c.var.services.scheduleDelivery()
    return c.json({ changed }, 200)
  })
