import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, instant, jsonResponse, requireMember } from "@/core/http"
import { getConversationPage, MESSAGE_PAGE_SIZE } from "../read-models/conversation/query"
import { readReceipts } from "../read-models/conversation/receipts"
import { searchMembers } from "../read-models/inbox/member-search"
import { listConversations } from "../read-models/inbox/query"
import { countUnreadConversations } from "../unread/service"
import { conversationParams, messagingContext } from "./context"
import { conversationNotFound, failures } from "./errors"

const InboxSchema = z
  .object({
    items: z.array(
      z.object({
        kind: z.enum(["direct", "group"]),
        id: z.string(),
        otherMemberProfileId: z.string().nullable(),
        otherMemberImage: z
          .string()
          .nullable()
          .openapi({ description: "Direct only: the active member’s avatar URL." }),
        otherMemberName: z
          .string()
          .nullable()
          .openapi({ description: "The other member, or the Group Conversation's name; null after Erasure." }),
        preview: z.string().nullable(),
        sentAt: instant(),
        unreadCount: z.int(),
        canSend: z
          .boolean()
          .openapi({ description: "False after departure or when the other member’s account is deactivated." })
      })
    )
  })
  .openapi("Inbox")

const ReceiptSchema = z.object({
  id: z.string(),
  name: z.string(),
  image: z.string().nullable(),
  lastReadSequence: z.int(),
  joinedAt: instant().nullable()
})

const ConversationPageSchema = z
  .object({
    kind: z.enum(["direct", "group"]),
    conversationId: z.string(),
    otherMemberName: z.string().nullable(),
    otherMemberIsFormer: z.boolean().openapi({ description: "Direct only: whether the other member has left CSK." }),
    otherMemberProfileId: z.string().nullable().openapi({ description: "Direct only: the active member's id." }),
    otherMemberImage: z.string().nullable().openapi({ description: "Direct only: the active member's avatar URL." }),
    canSend: z.boolean(),
    members: z.array(z.object({ id: z.string(), name: z.string(), image: z.string().nullable() })),
    receipts: z.array(ReceiptSchema),
    messages: z.array(
      z.object({
        id: z.string(),
        sequence: z.int(),
        text: z.string(),
        sentAt: instant(),
        authorUserId: z.string().nullable(),
        authorName: z.string().nullable(),
        isOwnMessage: z.boolean(),
        idempotencyKey: z
          .string()
          .nullable()
          .openapi({ description: "The key the caller sent the Message with; null on others' Messages." }),
        reactions: z.array(z.object({ emoji: z.string(), count: z.int(), mine: z.boolean() })),
        replyToSequence: z.int().nullable(),
        original: z.object({ authorName: z.string().nullable(), snippet: z.string() }).nullable()
      })
    ),
    hasOlder: z.boolean(),
    nextBeforeSequence: z.int().nullable(),
    newestSequence: z.int(),
    readToken: z
      .string()
      .nullable()
      .openapi({ description: "Proves the caller saw `newestSequence`; required to mark it read." })
  })
  .openapi("ConversationPage")

const listConversationsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/conversations",
  operationId: "listConversations",
  summary: "The caller's Direct and Group Conversations, most recent first.",
  description: "A departed member keeps the history retained for them, read-only.",
  tags: ["messaging"],
  responses: { 200: jsonResponse("The inbox.", InboxSchema), 401: errorResponses[401] }
})

const getConversationUnreadRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/conversations/unread",
  operationId: "getConversationUnread",
  summary: "How many of the caller's Conversations hold an unread Message.",
  tags: ["messaging"],
  responses: {
    200: jsonResponse("The unread count.", z.object({ count: z.int() }).openapi("ConversationUnread")),
    401: errorResponses[401]
  }
})

const searchMessageRecipientsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/conversations/recipients",
  operationId: "searchMessageRecipients",
  summary: "Other active members to start a Conversation with, by name or username.",
  tags: ["messaging"],
  request: { query: z.object({ query: z.string().max(200).default("") }) },
  responses: {
    200: jsonResponse(
      "Up to 20 members.",
      z
        .object({
          items: z.array(
            z.object({
              id: z.string(),
              name: z.string(),
              username: z.string().nullable(),
              image: z.string().nullable(),
              associationStatus: z.enum(ASSOCIATION_STATUS_VALUES).nullable()
            })
          )
        })
        .openapi("MessageRecipients")
    ),
    400: errorResponses[400],
    401: errorResponses[401]
  }
})

const getConversationRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/conversations/{conversationId}",
  operationId: "getConversation",
  summary: "A window of up to `limit` Messages, 50 by default, oldest first, ending before `before` when given.",
  tags: ["messaging"],
  request: {
    params: conversationParams,
    query: z.object({
      before: z.coerce.number().int().min(1).optional().openapi({ type: "integer" }),
      limit: z.coerce.number().int().min(1).max(MESSAGE_PAGE_SIZE).optional().openapi({ type: "integer" })
    })
  },
  responses: {
    200: jsonResponse("The Conversation page.", ConversationPageSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    ...failures(403, 404)
  }
})

const getConversationReceiptsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/conversations/{conversationId}/receipts",
  operationId: "getConversationReceipts",
  summary: "Only read positions shared with the caller; empty for nonparticipants and members who opt out.",
  tags: ["messaging"],
  request: { params: conversationParams },
  responses: {
    200: jsonResponse("The shared read positions.", z.object({ receipts: z.array(ReceiptSchema) })),
    401: errorResponses[401],
    ...failures(404)
  }
})

/** The inbox and a Conversation's page. Its GET `/conversations/{conversationId}` comes last, after the fixed paths. */
export const conversationReadingRouter = createRouter({ invalidParams: conversationNotFound })
  .openapi(listConversationsRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    const items = await listConversations(context)
    return c.json({ items: items.map((item) => ({ ...item, sentAt: item.sentAt.toISOString() })) }, 200)
  })
  .openapi(getConversationUnreadRoute, async (c) => {
    const { actor } = c.var
    return c.json({ count: await countUnreadConversations(c.var.services.database, actor.userId) }, 200)
  })
  .openapi(searchMessageRecipientsRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    return c.json({ items: await searchMembers(context, c.req.valid("query").query) }, 200)
  })
  .openapi(getConversationRoute, async (c) => {
    const context = messagingContext(c.var.services.database, c.var.actor, c.var.authorization)
    const page = await getConversationPage(context, {
      conversationId: c.req.valid("param").conversationId,
      beforeSequence: c.req.valid("query").before,
      limit: c.req.valid("query").limit
    })
    return c.json(
      {
        ...page,
        otherMemberProfileId: page.kind === "direct" ? page.otherMemberProfileId : null,
        otherMemberImage: page.kind === "direct" ? page.otherMemberImage : null,
        receipts: page.receipts.map((receipt) => ({ ...receipt, joinedAt: receipt.joinedAt?.toISOString() ?? null })),
        messages: page.messages.map((item) => ({
          ...item,
          authorUserId: item.authorUserId ?? null,
          authorName: item.authorName ?? null,
          sentAt: item.sentAt.toISOString()
        })),
        nextBeforeSequence: page.nextBeforeSequence ?? null,
        readToken: page.readToken ?? null
      },
      200
    )
  })
  .openapi(getConversationReceiptsRoute, async (c) => {
    const receipts = await readReceipts(
      c.var.services.database,
      c.req.valid("param").conversationId,
      c.var.actor.userId
    )
    return c.json(
      { receipts: receipts.map((receipt) => ({ ...receipt, joinedAt: receipt.joinedAt?.toISOString() ?? null })) },
      200
    )
  })
