import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { isReaction } from "@csk-hub/shared/shared/reactions"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonBody, requireMember } from "@/core/http"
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
  request: { params, ...jsonBody(z.object({ emoji: z.string().max(64).refine(isReaction) })) }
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
