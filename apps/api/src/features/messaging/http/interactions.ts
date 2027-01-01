import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { REACTIONS } from "@csk-hub/shared/shared/reactions"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonBody, jsonResponse, requireMember } from "@/core/http"
import { getUserPreferences, updateUserPreferences } from "@/core/preferences"
import { changeReaction, signalTyping } from "../sending"
import { conversationParams, messagingContext } from "./context"
import { conversationNotFound, failures } from "./errors"

const reactionRoute = {
  middleware: requireMember,
  path: "/conversations/{conversationId}/messages/{messageId}/reaction",
  responses: { 204: { description: "Reaction saved." }, 401: errorResponses[401], ...failures(400, 403, 404, 409) }
} as const
const params = conversationParams.extend({ messageId: z.uuid() })
const putReaction = createRoute({
  ...reactionRoute,
  tags: ["messaging"],
  method: "put",
  operationId: "setMessageReaction",
  summary: "Sets or replaces the caller’s reaction to a Message.",
  request: { params, ...jsonBody(z.object({ emoji: z.enum(REACTIONS) })) }
})
const removeReaction = createRoute({
  ...reactionRoute,
  tags: ["messaging"],
  method: "delete",
  operationId: "removeMessageReaction",
  summary: "Removes the caller’s reaction to a Message.",
  request: { params }
})
const typingRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/conversations/{conversationId}/typing",
  operationId: "signalTyping",
  summary: "Briefly lets other participants know the caller is typing.",
  tags: ["messaging"],
  request: { params: conversationParams },
  responses: { 204: { description: "Signal accepted." }, 401: errorResponses[401], ...failures(403, 404) }
})

const receipts = z.object({ readReceipts: z.boolean() })
const getReceipts = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/messaging/read-receipts",
  operationId: "getReadReceipts",
  summary: "Whether the caller shares and sees read receipts.",
  tags: ["messaging"],
  responses: { 200: jsonResponse("Sharing preference.", receipts), 401: errorResponses[401] }
})
const setReceipts = createRoute({
  method: "put",
  middleware: requireMember,
  path: "/messaging/read-receipts",
  operationId: "setReadReceipts",
  summary: "Choose whether to share and see read receipts.",
  tags: ["messaging"],
  request: jsonBody(receipts),
  responses: { 204: { description: "Preference saved." }, 401: errorResponses[401], ...failures(400, 403) }
})

export const interactionsRouter = createRouter({ invalidParams: conversationNotFound })
  .openapi(putReaction, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    await changeReaction(context, { ...c.req.valid("param"), ...c.req.valid("json") })
    c.var.services.scheduleDelivery()
    return c.body(null, 204)
  })
  .openapi(removeReaction, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    await changeReaction(context, { ...c.req.valid("param"), emoji: null })
    c.var.services.scheduleDelivery()
    return c.body(null, 204)
  })
  .openapi(typingRoute, async (c) => {
    if (c.var.request.impersonatedBy) throw new MessagingAccessError("conversation-send-forbidden")
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    await signalTyping(context, c.req.valid("param").conversationId, c.var.services.commandBroker)
    return c.body(null, 204)
  })
  .openapi(getReceipts, async (c) => {
    const { readReceipts } = await getUserPreferences(c.var.services.database, c.var.actor.userId)
    return c.json({ readReceipts }, 200)
  })
  .openapi(setReceipts, async (c) => {
    if (c.var.request.impersonatedBy) throw new MessagingAccessError("conversation-send-forbidden")
    await updateUserPreferences(c.var.services.database, c.var.actor.userId, c.req.valid("json"))
    return c.body(null, 204)
  })
