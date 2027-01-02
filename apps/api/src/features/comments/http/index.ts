import { COMMENT_MAX_LENGTH } from "@csk-hub/shared/shared/comments"
import { TAB_HEADER } from "@csk-hub/shared/core/realtime/events"
import { isReaction } from "@csk-hub/shared/shared/reactions"
import { createRoute, z } from "@hono/zod-openapi"
import type { Context } from "hono"
import {
  changeAuthor,
  commandResponses,
  createRouter,
  cursorPage,
  CursorQuerySchema,
  errorResponses,
  instant,
  jsonBody,
  jsonResponse,
  type MemberEnv,
  notFound,
  requireMember,
  validationFailure
} from "@/core/http"
import type { Transaction } from "@/core/db"
import { logger } from "@/core/logging"
import { type Parent, type Scope, withDiscussion } from "../access"
import {
  addComment,
  decodeCursor,
  deleteComment,
  editComment,
  ReactionLimitError,
  readDiscussion,
  setCommentReaction,
  setPostReaction
} from "../discussion"

const path = "/discussions/{kind}/{parentId}/comments"
const params = z.object({ kind: z.enum(["posts", "events"]), parentId: z.uuid() })
const commentParams = params.extend({ commentId: z.uuid() })
const text = jsonBody(z.object({ text: z.string().trim().min(1).max(COMMENT_MAX_LENGTH) }))
const reactions = z.array(z.object({ emoji: z.string(), count: z.int(), mine: z.boolean() }).openapi("ReactionCount"))
const item = z
  .object({
    id: z.uuid(),
    parentCommentId: z.uuid().nullable(),
    deleted: z.boolean(),
    replyCount: z.int().nonnegative(),
    authorName: z.string().nullable(),
    authorImage: z.string().nullable(),
    authorIsFormer: z.boolean(),
    text: z.string(),
    createdAt: instant(),
    editedAt: instant().nullable(),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
    reactions
  })
  .openapi("DiscussionComment")
const page = cursorPage("CommentPage", item).extend({ postReactions: reactions }).openapi("DiscussionPage")
const common = { tags: ["comments"], middleware: requireMember }
const write = { ...common, responses: { ...commandResponses("Saved."), 404: errorResponses[404] } }

const listCommentsRoute = createRoute({
  ...common,
  method: "get",
  path,
  operationId: "listComments",
  summary: "Read root comments or a single thread’s replies, newest first.",
  request: {
    params,
    query: CursorQuerySchema.extend({
      limit: z.coerce.number().int().min(1).max(100).default(20),
      parentCommentId: z.uuid().optional()
    })
  },
  responses: {
    200: jsonResponse("Comments and reactions.", page),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})
const addCommentRoute = createRoute({
  ...common,
  method: "post",
  path,
  operationId: "addComment",
  summary: "Add a plain text root comment or a reply; retry a request UUID idempotently.",
  request: {
    params,
    ...jsonBody(
      z.object({
        text: z.string().trim().min(1).max(COMMENT_MAX_LENGTH),
        parentCommentId: z.uuid().optional(),
        requestId: z.uuid().optional()
      })
    )
  },
  responses: {
    200: jsonResponse(
      "The saved comment and authoritative counts.",
      z
        .object({ comment: item, commentCount: z.int(), parentReplyCount: z.int().nullable() })
        .openapi("SavedDiscussionComment")
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})
const editCommentRoute = createRoute({
  ...write,
  method: "patch",
  path: `${path}/{commentId}`,
  operationId: "editComment",
  summary: "Edit your comment.",
  request: { params: commentParams, ...text }
})
const deleteCommentRoute = createRoute({
  ...write,
  method: "delete",
  path: `${path}/{commentId}`,
  operationId: "deleteComment",
  summary: "Remove your comment or moderate a discussion.",
  request: { params: commentParams }
})
const setReactionRoute = createRoute({
  ...write,
  method: "put",
  path: "/discussions/{kind}/{parentId}/reaction",
  operationId: "setDiscussionReaction",
  summary: "Set your single reaction on a comment. Send null to remove it.",
  request: {
    params,
    ...jsonBody(z.object({ commentId: z.uuid(), emoji: z.string().max(64).refine(isReaction).nullable() }))
  }
})

const setPostReactionRoute = createRoute({
  ...common,
  method: "put",
  path: "/discussions/posts/{parentId}/reactions",
  operationId: "setPostReaction",
  summary: "Add or remove one of your reactions on a Post.",
  request: {
    params: z.object({ parentId: z.uuid() }),
    ...jsonBody(z.object({ emoji: z.string().max(64).refine(isReaction), active: z.boolean() }))
  },
  responses: {
    200: jsonResponse("Current Post reaction counts.", z.object({ reactions }).openapi("PostReactions")),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404]
  }
})

async function change<T>(
  c: Context<MemberEnv>,
  target: Parent,
  work: (tx: Transaction, scope: Scope) => Promise<T | null>
) {
  const sourceTab = z.uuid().safeParse(c.req.header(TAB_HEADER)).data
  const result = await withDiscussion(c.var.services.database, c.var.actor.userId, target, "write", work, sourceTab)
  if (result !== null) c.var.services.scheduleDelivery()
  return result
}

async function save<T>(
  c: Context<MemberEnv>,
  target: Parent,
  work: (tx: Transaction, scope: Scope) => Promise<T | null>,
  onSaved?: (result: T) => void
) {
  const result = await change(c, target, work)
  if (result === null) return notFound(c)
  onSaved?.(result)
  return c.body(null, 204)
}

export const commentsRouter = createRouter({ invalidParams: notFound })
  .openapi(listCommentsRoute, async (c) => {
    const target = c.req.valid("param")
    const { limit, cursor, parentCommentId } = c.req.valid("query")
    const after = cursor ? decodeCursor(cursor) : null
    if (cursor && !after) return validationFailure(c, [{ path: ["cursor"], code: "invalid_value" }])
    const data = await withDiscussion(c.var.services.database, c.var.actor.userId, target, "read", (tx, scope) =>
      readDiscussion(tx, scope, target, limit, after, parentCommentId)
    )
    return data ? c.json(data, 200) : notFound(c)
  })
  .openapi(addCommentRoute, async (c) => {
    const target = c.req.valid("param")
    const { text, parentCommentId, requestId } = c.req.valid("json")
    const data = await change(c, target, (tx, scope) => addComment(tx, scope, target, text, parentCommentId, requestId))
    return data ? c.json(data, 200) : notFound(c)
  })
  .openapi(editCommentRoute, (c) => {
    const target = c.req.valid("param")
    return save(c, target, (tx, scope) => editComment(tx, scope, target, c.req.valid("json").text))
  })
  .openapi(deleteCommentRoute, (c) => {
    const target = c.req.valid("param")
    return save(
      c,
      target,
      (tx, scope) => deleteComment(tx, scope, target),
      ({ authorId }) => {
        if (authorId !== c.var.actor.userId)
          logger.audit("comment.removed", { ...target, authorId, ...changeAuthor(c) })
      }
    )
  })
  .openapi(setReactionRoute, (c) => {
    const target = c.req.valid("param")
    return save(c, target, (tx, scope) => setCommentReaction(tx, scope, target, c.req.valid("json")))
  })
  .openapi(setPostReactionRoute, async (c) => {
    const { parentId } = c.req.valid("param")
    const target = { kind: "posts", parentId } as const
    try {
      const data = await change(c, target, (tx, scope) => setPostReaction(tx, scope, parentId, c.req.valid("json")))
      return data ? c.json({ reactions: data }, 200) : notFound(c)
    } catch (error) {
      if (error instanceof ReactionLimitError) return validationFailure(c, [{ path: ["emoji"], code: "too_big" }])
      throw error
    }
  })
