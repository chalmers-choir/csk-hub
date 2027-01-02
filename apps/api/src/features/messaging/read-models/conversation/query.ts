import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { and, asc, desc, eq, isNull, lt, sql } from "drizzle-orm"
import { associationMembership, currentAssociationOf } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import {
  conversation,
  directConversation,
  groupConversation,
  groupMembership,
  message
} from "@/core/db/schema/messaging"
import { groupHistoryVisibility } from "../../group-conversations/access"
import type { MessagingContext } from "../../model/context"
import { canReceiveDirectMessages, getDirectCounterpartId } from "../../model/direct-conversation"
import { decryptMessageText } from "../../model/message-text"
import { messageDetails } from "./details"
import { createReadToken } from "./read-token"
import { readReceipts } from "./receipts"

export const MESSAGE_PAGE_SIZE = 50

type ConversationWindow = { conversationId: string; beforeSequence?: number; limit?: number }

async function getDirectConversationPage(
  { database, authorize }: MessagingContext,
  { conversationId, beforeSequence, limit = MESSAGE_PAGE_SIZE }: ConversationWindow
) {
  const { userId } = await authorize({ action: "app.access" })
  const [pair] = await database
    .select({ firstMemberId: directConversation.firstMemberId, secondMemberId: directConversation.secondMemberId })
    .from(directConversation)
    .where(eq(directConversation.conversationId, conversationId))
    .limit(1)

  if (!pair) throw new MessagingAccessError("conversation-not-found")

  const otherMemberId = getDirectCounterpartId(pair, userId)
  if (otherMemberId === undefined) throw new MessagingAccessError("conversation-view-forbidden")

  const [otherMember] = otherMemberId
    ? await database
        .select({
          name: user.name,
          image: user.image,
          banned: user.banned,
          associationStatus: associationMembership.status
        })
        .from(user)
        .leftJoin(associationMembership, currentAssociationOf(user.id))
        .where(eq(user.id, otherMemberId))
        .limit(1)
    : []

  const rows = await database
    .select({
      id: message.id,
      sequence: message.sequence,
      replyToSequence: message.replyToSequence,
      text: message.text,
      sentAt: message.sentAt,
      authorUserId: message.authorUserId,
      idempotencyKey: message.idempotencyKey
    })
    .from(message)
    .where(
      and(eq(message.conversationId, conversationId), beforeSequence ? lt(message.sequence, beforeSequence) : undefined)
    )
    .orderBy(desc(message.sequence))
    .limit(limit + 1)

  const hasOlder = rows.length > limit
  const messages = rows
    .slice(0, limit)
    .reverse()
    .map((row) => ({
      ...row,
      text: decryptMessageText({ conversationId, sequence: row.sequence }, row.text),
      authorName: null as string | null,
      isOwnMessage: row.authorUserId === userId,
      idempotencyKey: row.authorUserId === userId ? row.idempotencyKey : null
    }))

  const newestSequence = messages.at(-1)?.sequence ?? 0

  return {
    kind: "direct" as const,
    members: [] as { id: string; name: string; image: string | null }[],
    conversationId,
    otherMemberName: otherMember?.name ?? null,
    otherMemberIsFormer: otherMember?.associationStatus === "former",
    otherMemberProfileId: otherMember && !otherMember.banned ? otherMemberId : null,
    otherMemberImage:
      otherMember && !otherMember.banned && otherMemberId && avatarFileId(otherMember.image, otherMemberId)
        ? otherMember.image
        : null,
    canSend: canReceiveDirectMessages({
      exists: Boolean(otherMember),
      banned: otherMember?.banned ?? false
    }),
    receipts: await readReceipts(database, conversationId, userId),
    messages: await messageDetails(database, conversationId, userId, messages, null),
    hasOlder,
    nextBeforeSequence: hasOlder ? messages[0]?.sequence : undefined,
    newestSequence,
    readToken: newestSequence ? createReadToken(conversationId, userId, newestSequence) : undefined
  }
}

/** On one committed state, so the point where the viewer left can't move while their Messages load. */
async function getGroupConversationPage(
  { database, authorize }: MessagingContext,
  { conversationId, beforeSequence, limit = MESSAGE_PAGE_SIZE }: ConversationWindow
) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const { userId } = await authorize({ action: "app.access" }, tx)
    const [membership] = await tx
      .select({
        name: groupConversation.name,
        leftAt: groupMembership.leftAt,
        visibleThrough: groupMembership.historyVisibleThroughSequence
      })
      .from(groupMembership)
      .innerJoin(groupConversation, eq(groupConversation.conversationId, groupMembership.conversationId))
      .where(and(eq(groupMembership.conversationId, conversationId), eq(groupMembership.userId, userId)))
      .limit(1)
    if (!membership) throw new MessagingAccessError("conversation-view-forbidden")
    const rows = await tx
      .select({
        id: message.id,
        sequence: message.sequence,
        replyToSequence: message.replyToSequence,
        text: message.text,
        sentAt: message.sentAt,
        authorUserId: message.authorUserId,
        authorName: user.name,
        idempotencyKey: message.idempotencyKey
      })
      .from(message)
      .leftJoin(user, eq(user.id, message.authorUserId))
      .where(
        and(
          eq(message.conversationId, conversationId),
          groupHistoryVisibility(message.sequence, membership.visibleThrough),
          beforeSequence ? lt(message.sequence, beforeSequence) : undefined
        )
      )
      .orderBy(desc(message.sequence))
      .limit(limit + 1)
    const hasOlder = rows.length > limit
    const messages = rows
      .slice(0, limit)
      .reverse()
      .map((row) => ({
        ...row,
        text: decryptMessageText({ conversationId, sequence: row.sequence }, row.text),
        isOwnMessage: row.authorUserId === userId,
        idempotencyKey: row.authorUserId === userId ? row.idempotencyKey : null
      }))
    const newestSequence = messages.at(-1)?.sequence ?? 0
    const canSend = membership.leftAt === null
    const members = canSend
      ? (
          await tx
            .select({ id: user.id, name: user.name, image: user.image, banned: user.banned })
            .from(groupMembership)
            .innerJoin(user, eq(user.id, groupMembership.userId))
            .where(and(eq(groupMembership.conversationId, conversationId), isNull(groupMembership.leftAt)))
            .orderBy(asc(user.name), asc(user.id))
        ).map(({ id, name, image, banned }) => ({
          id,
          name,
          image: !banned && avatarFileId(image, id) ? image : null
        }))
      : []
    return {
      kind: "group" as const,
      otherMemberIsFormer: false,
      conversationId,
      otherMemberName: membership.name,
      canSend,
      members,
      receipts: canSend ? await readReceipts(tx, conversationId, userId) : [],
      messages: await messageDetails(tx, conversationId, userId, messages, membership.leftAt),
      hasOlder,
      nextBeforeSequence: hasOlder ? messages[0]?.sequence : undefined,
      newestSequence,
      readToken: newestSequence ? createReadToken(conversationId, userId, newestSequence) : undefined
    }
  })
}

export async function getConversationPage(context: MessagingContext, window: ConversationWindow) {
  const { database } = context
  const [target] = await database
    .select({ kind: conversation.kind })
    .from(conversation)
    .where(eq(conversation.id, window.conversationId))
    .limit(1)
  if (!target) throw new MessagingAccessError("conversation-not-found")
  return target.kind === "group"
    ? getGroupConversationPage(context, window)
    : getDirectConversationPage(context, window)
}
