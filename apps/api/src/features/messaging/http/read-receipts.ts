import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonBody, jsonResponse, requireMember } from "@/core/http"
import { getUserPreferences, updateUserPreferences } from "@/core/preferences"
import { failures } from "./errors"

const ReadReceiptsSchema = z.object({ readReceipts: z.boolean() })
const getReadReceiptsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/messaging/read-receipts",
  operationId: "getReadReceipts",
  summary: "Whether the caller shares and sees read receipts.",
  tags: ["messaging"],
  responses: { 200: jsonResponse("Sharing preference.", ReadReceiptsSchema), 401: errorResponses[401] }
})
const setReadReceiptsRoute = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/messaging/read-receipts",
  operationId: "setReadReceipts",
  summary: "Choose whether to share and see read receipts.",
  tags: ["messaging"],
  request: jsonBody(ReadReceiptsSchema),
  responses: { 204: { description: "Preference saved." }, 401: errorResponses[401], ...failures(400, 403) }
})

/** Whether the caller shares and sees read receipts, in every Conversation. */
export const readReceiptsRouter = createRouter()
  .openapi(getReadReceiptsRoute, async (c) => {
    const { readReceipts } = await getUserPreferences(c.var.services.database, c.var.actor.userId)
    return c.json({ readReceipts }, 200)
  })
  .openapi(setReadReceiptsRoute, async (c) => {
    if (c.var.request.impersonatedBy) throw new MessagingAccessError("conversation-send-forbidden")
    await updateUserPreferences(c.var.services.database, c.var.actor.userId, c.req.valid("json"))
    return c.body(null, 204)
  })
