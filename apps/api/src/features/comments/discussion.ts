import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { compareReactions, MAX_POST_REACTIONS, type Reaction } from "@csk-hub/shared/shared/reactions"
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { comment, commentReaction, postReaction } from "@/core/db/schema/comments"
import type { Parent, Scope } from "./access"

function belongsTo({ kind, parentId }: Parent) {
  return eq(kind === "events" ? comment.eventId : comment.postId, parentId)
}

const cursorSchema = z.tuple([z.iso.datetime({ precision: 3 }), z.uuid()])
type Cursor = z.infer<typeof cursorSchema>

export function decodeCursor(value: string) {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")))
  } catch {
    return null
  }
}

export async function readDiscussion(
  tx: Transaction,
  scope: Scope,
  target: Parent,
  limit: number,
  after: Cursor | null,
  parentCommentId?: string,
  onlyId?: string
) {
  const { access, parent, userId } = scope
  if (parentCommentId && !onlyId) {
    const [root] = await tx
      .select({ id: comment.id })
      .from(comment)
      .where(and(belongsTo(target), eq(comment.id, parentCommentId), isNull(comment.parentCommentId)))
    if (!root) return null
  }
  const older = after
    ? sql`(${comment.createdAt},${comment.id}) < (${after[0]}::timestamptz,${after[1]}::uuid)`
    : undefined
  const rows = await tx
    .select({
      id: comment.id,
      text: comment.text,
      createdAt: comment.createdAt,
      editedAt: comment.editedAt,
      deletedAt: comment.deletedAt,
      authorId: comment.authorId,
      authorName: user.name,
      authorImage: user.image,
      authorIsFormer: sql<boolean>`${associationMembership.status} is not distinct from 'former'`,
      banned: user.banned
    })
    .from(comment)
    .leftJoin(user, eq(comment.authorId, user.id))
    .leftJoin(associationMembership, currentAssociationOf(user.id))
    .where(
      and(
        belongsTo(target),
        parentCommentId ? eq(comment.parentCommentId, parentCommentId) : isNull(comment.parentCommentId),
        older,
        onlyId ? eq(comment.id, onlyId) : undefined
      )
    )
    .orderBy(desc(comment.createdAt), desc(comment.id))
    .limit(limit + 1)
  const page = rows.slice(0, limit)
  const last = page.at(-1)

  const postReactions =
    target.kind === "posts" && !parentCommentId && !onlyId ? await readPostReactions(tx, target.parentId, userId) : []
  const replyCounts =
    !parentCommentId && page.length
      ? await tx
          .select({ rootId: comment.parentCommentId, count: count() })
          .from(comment)
          .where(
            and(
              belongsTo(target),
              inArray(
                comment.parentCommentId,
                page.map(({ id }) => id)
              )
            )
          )
          .groupBy(comment.parentCommentId)
      : []
  const repliesByRoot = new Map(replyCounts.map(({ rootId, count }) => [rootId, count]))
  const reactions = page.length
    ? await tx
        .select({
          emoji: commentReaction.emoji,
          count: count(),
          mine: sql<boolean>`bool_or(${commentReaction.userId} = ${userId})`,
          commentId: commentReaction.commentId
        })
        .from(commentReaction)
        .where(
          inArray(
            commentReaction.commentId,
            page.map((row) => row.id)
          )
        )
        .groupBy(commentReaction.commentId, commentReaction.emoji)
    : []
  const inMenuOrder = <Row extends { emoji: Reaction }>(rows: Row[]) =>
    rows.toSorted((a, b) => compareReactions(a.emoji, b.emoji))
  const byComment = Map.groupBy(inMenuOrder(reactions), (row) => row.commentId)
  return {
    items: page.map(({ authorId, authorImage, banned, createdAt, editedAt, deletedAt, ...row }) => {
      const context = { parent, comment: { authorId } }
      return {
        ...row,
        parentCommentId: parentCommentId ?? null,
        deleted: deletedAt !== null,
        replyCount: repliesByRoot.get(row.id) ?? 0,
        createdAt: createdAt.toISOString(),
        editedAt: editedAt?.toISOString() ?? null,
        authorImage: authorId && !banned && avatarFileId(authorImage, authorId) ? authorImage : null,
        canEdit: !deletedAt && access.can({ action: "comment.edit", context }),
        canDelete: !deletedAt && access.can({ action: "comment.delete", context }),
        reactions: (byComment.get(row.id) ?? []).map(({ commentId: _, ...reaction }) => reaction)
      }
    }),
    postReactions,
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.createdAt.toISOString(), last.id])).toString("base64url")
        : null
  }
}

export async function addComment(
  tx: Transaction,
  scope: Scope,
  target: Parent,
  text: string,
  replyTo?: string,
  requestId?: string
) {
  const { userId } = scope
  let parentCommentId: string | null = null
  if (replyTo) {
    const thread = await lockThread(tx, { ...target, commentId: replyTo })
    if (!thread || thread.stored.deletedAt) return null
    parentCommentId = thread.rootId
  }
  // The request UUID is a proposal for a server-persisted ID, not authority. Retries are
  // idempotent only for the exact same member, discussion, thread and text.
  const [inserted] = await tx
    .insert(comment)
    .values({
      id: requestId,
      authorId: userId,
      text,
      parentCommentId,
      ...(target.kind === "posts" ? { postId: target.parentId } : { eventId: target.parentId })
    })
    .onConflictDoNothing({ target: comment.id })
    .returning({ id: comment.id })
  const id = inserted?.id ?? requestId
  if (!id) return null
  if (!inserted) {
    const [same] = await tx
      .select({ id: comment.id })
      .from(comment)
      .where(
        and(
          belongsTo(target),
          eq(comment.id, id),
          eq(comment.authorId, userId),
          eq(comment.text, text),
          isNull(comment.deletedAt),
          parentCommentId ? eq(comment.parentCommentId, parentCommentId) : isNull(comment.parentCommentId)
        )
      )
      .for("share")
    if (!same) return null
  }
  const result = await readDiscussion(tx, scope, target, 1, null, parentCommentId ?? undefined, id)
  const created = result?.items[0]
  if (!created) return null
  return {
    comment: created,
    commentCount: await tx.$count(comment, and(belongsTo(target), isNull(comment.deletedAt))),
    parentReplyCount: parentCommentId
      ? await tx.$count(comment, and(belongsTo(target), eq(comment.parentCommentId, parentCommentId)))
      : null
  }
}

type CommentTarget = Parent & { commentId: string }

const selected = (target: CommentTarget) => and(belongsTo(target), eq(comment.id, target.commentId))
const storedColumns = {
  id: comment.id,
  authorId: comment.authorId,
  parentCommentId: comment.parentCommentId,
  deletedAt: comment.deletedAt
}

async function lockComment(tx: Transaction, target: CommentTarget) {
  const [row] = await tx.select(storedColumns).from(comment).where(selected(target)).for("update")
  return row ?? null
}

/** All insertion/deletion within a thread locks its root first, including replies to replies. */
async function lockThread(tx: Transaction, target: CommentTarget) {
  const [candidate] = await tx.select(storedColumns).from(comment).where(selected(target))
  if (!candidate) return null
  const rootId = candidate.parentCommentId ?? candidate.id
  const root = await lockComment(tx, { ...target, commentId: rootId })
  if (!root || root.parentCommentId !== null) return null
  const stored = candidate.parentCommentId ? await lockComment(tx, target) : root
  if (!stored || (stored.parentCommentId !== null && stored.parentCommentId !== rootId)) return null
  return { rootId, root, stored }
}

export async function editComment(tx: Transaction, { access, parent }: Scope, target: CommentTarget, text: string) {
  const stored = await lockComment(tx, target)
  if (!stored || stored.deletedAt) return null
  access.requirePermission({ action: "comment.edit", context: { parent, comment: stored } })
  await tx.update(comment).set({ text, editedAt: new Date() }).where(selected(target))
  return true
}

/** Returns whose Comment it was, so that the caller can log a removal by someone else. */
export async function deleteComment(tx: Transaction, { access, parent }: Scope, target: CommentTarget) {
  const thread = await lockThread(tx, target)
  if (!thread || thread.stored.deletedAt) return null
  const { stored, root, rootId } = thread
  access.requirePermission({ action: "comment.delete", context: { parent, comment: stored } })
  const replies = () => tx.$count(comment, and(belongsTo(target), eq(comment.parentCommentId, rootId)))
  if (stored.id === rootId && (await replies()) > 0) {
    // Only the structure survives deletion; never retain the removed text, author or reactions.
    await tx
      .update(comment)
      .set({ text: "", authorId: null, editedAt: null, deletedAt: new Date() })
      .where(selected(target))
    await tx.delete(commentReaction).where(eq(commentReaction.commentId, stored.id))
  } else {
    await tx.delete(comment).where(selected(target))
    if (root.deletedAt && (await replies()) === 0)
      await tx.delete(comment).where(selected({ ...target, commentId: rootId }))
  }
  return { authorId: stored.authorId }
}

async function readPostReactions(tx: Transaction, postId: string, userId: string) {
  const rows = await tx
    .select({
      emoji: postReaction.emoji,
      count: count(),
      mine: sql<boolean>`bool_or(${postReaction.userId} = ${userId})`
    })
    .from(postReaction)
    .where(eq(postReaction.postId, postId))
    .groupBy(postReaction.emoji)
  return rows.toSorted((a, b) => compareReactions(a.emoji, b.emoji))
}

/** The member already has as many different Reactions on the Post as they may. */
export class ReactionLimitError extends Error {}

export async function setPostReaction(
  tx: Transaction,
  { userId }: Scope,
  postId: string,
  { emoji, active }: { emoji: Reaction; active: boolean }
) {
  if (active) {
    // Requests sent at the same moment can slip past the limit by a few. It only bounds the list, so it takes no lock.
    await tx.execute(sql`
      INSERT INTO ${postReaction} (post_id, user_id, emoji)
      SELECT ${postId}::uuid, ${userId}::text, ${emoji}::text
      WHERE (
        SELECT count(*) FROM ${postReaction}
        WHERE ${postReaction.postId} = ${postId}::uuid AND ${postReaction.userId} = ${userId}::text
      ) < ${MAX_POST_REACTIONS}::int
      ON CONFLICT DO NOTHING
    `)
  } else {
    await tx
      .delete(postReaction)
      .where(and(eq(postReaction.postId, postId), eq(postReaction.userId, userId), eq(postReaction.emoji, emoji)))
  }
  const reactions = await readPostReactions(tx, postId, userId)
  if (active && !reactions.some((reaction) => reaction.emoji === emoji && reaction.mine)) throw new ReactionLimitError()
  return reactions
}

export async function setCommentReaction(
  tx: Transaction,
  { userId }: Scope,
  target: Parent,
  { commentId, emoji }: { commentId: string; emoji: Reaction | null }
) {
  const [row] = await tx
    .select({ id: comment.id })
    .from(comment)
    .where(and(belongsTo(target), eq(comment.id, commentId), isNull(comment.deletedAt)))
    .for("share")
  if (!row) return null
  if (!emoji) {
    await tx
      .delete(commentReaction)
      .where(and(eq(commentReaction.commentId, commentId), eq(commentReaction.userId, userId)))
  } else {
    await tx
      .insert(commentReaction)
      .values({ commentId, userId, emoji, createdAt: sql`clock_timestamp()` })
      .onConflictDoUpdate({
        target: [commentReaction.commentId, commentReaction.userId],
        set: { emoji, createdAt: sql`clock_timestamp()` }
      })
  }
  return true
}
