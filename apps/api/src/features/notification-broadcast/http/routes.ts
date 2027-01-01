import { $, createRoute, z } from "@hono/zod-openapi"
import { defineMiddleware } from "hono/handler"
import {
  apiError,
  createRouter,
  errorResponses,
  jsonBody,
  jsonResponse,
  type MemberEnv,
  requireMember,
  ValidationErrorSchema
} from "@/core/http"
import { notifyUsers, searchNotificationRecipients } from "../service"

const BroadcastResultSchema = z
  .union([
    z.object({ success: z.literal(true), delivery: z.literal("queued"), queued: z.int() }),
    z.object({
      success: z.literal(true),
      delivery: z.literal("sent"),
      accepted: z.int(),
      failed: z.int(),
      failureCategories: z.record(z.string(), z.int())
    }),
    z.object({ success: z.literal(false), error: z.enum(["noRecipients", "noActiveSubscriptions", "deliveryFailed"]) })
  ])
  .openapi("BroadcastResult")

const BroadcastErrorSchema = z.object({ code: z.enum(["MESSAGE_REQUIRED", "USER_REQUIRED"]) }).openapi("BroadcastError")

const sendBroadcastRoute = createRoute({
  method: "post",
  path: "/broadcasts",
  operationId: "sendBroadcast",
  summary: "Sends an Admin broadcast to every active User or to the selected Users.",
  description: "Push is sent immediately. When realtime is configured, in-app notifications are queued separately.",
  tags: ["broadcasts"],
  request: jsonBody(z.object({ message: z.string(), userIds: z.array(z.string()).optional() })),
  responses: {
    200: jsonResponse("Queued for in-app delivery or accepted by a push provider.", BroadcastResultSchema),
    400: jsonResponse("An invalid broadcast request.", z.union([ValidationErrorSchema, BroadcastErrorSchema])),
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const searchBroadcastRecipientsRoute = createRoute({
  method: "get",
  path: "/broadcasts/recipients",
  operationId: "searchBroadcastRecipients",
  summary: "Finds up to 25 eligible Users by name or email.",
  tags: ["broadcasts"],
  request: { query: z.object({ search: z.string().max(200).optional() }) },
  responses: {
    200: jsonResponse(
      "Recipients. Only Users with active push subscriptions are reachable when requiresPush is true.",
      z
        .object({
          users: z.array(z.object({ id: z.string(), name: z.string(), email: z.string() })),
          requiresPush: z.boolean()
        })
        .openapi("BroadcastRecipients")
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const broadcaster = defineMiddleware<MemberEnv>(async (c, next) => {
  c.var.authorization.requirePermission({ action: "notification.broadcast" })
  await next()
})

/** Broadcast notifications, mounted under `/api/v1`. */
export const broadcastsRouter = $(createRouter<MemberEnv>().use("/broadcasts/*", requireMember, broadcaster))
  .openapi(sendBroadcastRoute, async (c) => {
    const body = c.req.valid("json")
    const message = body.message.trim()
    if (!message) return apiError(c, 400, "MESSAGE_REQUIRED")
    if (body.userIds?.length === 0) return apiError(c, 400, "USER_REQUIRED")
    const context = { database: c.var.services.database, scheduleDelivery: c.var.services.scheduleDelivery }
    return c.json(await notifyUsers(context, { message, userIds: body.userIds }), 200)
  })
  .openapi(searchBroadcastRecipientsRoute, async (c) =>
    c.json(await searchNotificationRecipients(c.var.services.database, c.req.valid("query").search ?? ""), 200)
  )
