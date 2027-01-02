import { groupMemberIds } from "@csk-hub/shared/features/messaging/model/group-conversation"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, jsonBody, jsonResponse, requireMember } from "@/core/http"
import { createGroupConversation } from "../group-conversations"
import { markConversationRead } from "../read-models/conversation/read"
import { sendMessage, startDirectConversation } from "../sending"
import { ConversationRefSchema, conversationParams, messagingContext } from "./context"
import { conversationNotFound, failures } from "./errors"

const startConversationRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/conversations",
  operationId: "startConversation",
  summary: "Starts or opens a Direct Conversation (one member) or creates a named Group Conversation.",
  description: "Retrying with the same `idempotencyKey` returns the original Conversation instead of creating another.",
  tags: ["messaging"],
  request: jsonBody(
    z.object({
      memberIds: z.array(z.string()).min(1),
      text: z.string().optional().openapi({ description: "Optional first Message for a Direct Conversation." }),
      name: z.string().optional().openapi({ description: "Required for a Group Conversation." }),
      idempotencyKey: z.string()
    })
  ),
  responses: {
    200: jsonResponse(
      "The Conversation, and whether this request created it without a Message.",
      ConversationRefSchema.extend({ createdEmpty: z.boolean() }).openapi("StartedConversation")
    ),
    401: errorResponses[401],
    ...failures(400, 403, 404, 409)
  }
})

const sendMessageRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/conversations/{conversationId}/messages",
  operationId: "sendMessage",
  summary: "Appends a Message. Retrying with the same `idempotencyKey` returns the original Message.",
  description: "Reusing a key for different text or a different reply target is `IDEMPOTENCY_KEY_REUSED`.",
  tags: ["messaging"],
  request: {
    params: conversationParams,
    ...jsonBody(
      z.object({ text: z.string(), idempotencyKey: z.string(), replyToSequence: z.int().positive().optional() })
    )
  },
  responses: {
    200: jsonResponse(
      "The Message; `created` is false for a retry.",
      z
        .object({ conversationId: z.string(), id: z.string(), sequence: z.int(), created: z.boolean() })
        .openapi("SentMessage")
    ),
    401: errorResponses[401],
    ...failures(400, 403, 404, 409)
  }
})

const markConversationReadRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/conversations/{conversationId}/read",
  operationId: "markConversationRead",
  summary: "Advances the caller's read cursor to a Message they were shown.",
  tags: ["messaging"],
  request: { params: conversationParams, ...jsonBody(z.object({ sequence: z.int(), token: z.string() })) },
  responses: {
    200: jsonResponse(
      "Whether the cursor moved.",
      z.object({ changed: z.boolean() }).openapi("ConversationReadResult")
    ),
    401: errorResponses[401],
    ...failures(400, 403)
  }
})

/** Starting Conversations, sending Messages and marking them read. */
export const messagesRouter = createRouter({ invalidParams: conversationNotFound })
  .openapi(startConversationRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    const input = c.req.valid("json")
    const memberIds = groupMemberIds(input.memberIds)
    const result =
      memberIds.length === 1
        ? await startDirectConversation(context, {
            recipientId: memberIds[0],
            text: input.text,
            idempotencyKey: input.idempotencyKey
          })
        : await createGroupConversation(context, {
            name: input.name,
            memberIds,
            idempotencyKey: input.idempotencyKey
          })
    if (!("created" in result) || result.created) c.var.services.scheduleDelivery()
    return c.json({ conversationId: result.conversationId, createdEmpty: result.createdEmpty }, 200)
  })
  .openapi(sendMessageRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    const input = c.req.valid("json")
    const result = await sendMessage(context, { conversationId: c.req.valid("param").conversationId, ...input })
    if (result.created) c.var.services.scheduleDelivery()
    return c.json(
      { conversationId: result.conversationId, id: result.id, sequence: result.sequence, created: result.created },
      200
    )
  })
  .openapi(markConversationReadRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    const { sequence, token } = c.req.valid("json")
    const changed = await markConversationRead(context, {
      conversationId: c.req.valid("param").conversationId,
      sequence,
      token
    })
    if (changed) c.var.services.scheduleDelivery()
    return c.json({ changed }, 200)
  })
