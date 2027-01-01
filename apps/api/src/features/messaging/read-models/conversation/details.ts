import { and, count, eq, gt, inArray, lt, lte, sql } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { message, messageReaction } from "@/core/db/schema/messaging"
import { userPreferences } from "@/core/db/schema/user-preferences"
import { userPreferencesSchema } from "@/core/preferences/schema"
import { queueActivity } from "@/core/realtime/outbox"
import { activeConversationUsers } from "../../activity"
import { messageSnippet } from "../../activity/message-snippet"
import { decryptMessageText } from "../../model/message-text"

async function sharingMembers(database: Database, conversationId: string, userId: string) {
  const participants = activeConversationUsers(database, conversationId).as("participants")
  const rows = await database
    .select({
      id: participants.id,
      name: participants.name,
      lastReadSequence: participants.lastReadSequence,
      joinedAt: participants.joinedAt,
      preferences: userPreferences.preferences
    })
    .from(participants)
    .leftJoin(userPreferences, eq(userPreferences.userId, participants.id))
  const sharing = rows.filter((row) => userPreferencesSchema.parse(row.preferences).readReceipts)
  return sharing.some((row) => row.id === userId) ? sharing : []
}

export async function readReceipts(database: Database, conversationId: string, userId: string) {
  const members = await sharingMembers(database, conversationId, userId)
  return members
    .filter((row) => row.id !== userId)
    .map(({ name, lastReadSequence, joinedAt }) => ({ name, lastReadSequence, joinedAt }))
}

export async function queueReadReceipts(
  tx: Transaction,
  conversationId: string,
  userId: string,
  previous: number,
  sequence: number
) {
  if (!getEnv().REDIS_URL) return
  const members = await sharingMembers(tx, conversationId, userId)
  const reader = members.find((row) => row.id === userId)
  if (!reader) return
  const authors = await tx
    .selectDistinct({ id: message.authorUserId })
    .from(message)
    .where(
      and(
        eq(message.conversationId, conversationId),
        gt(message.sequence, previous),
        lte(message.sequence, sequence),
        reader.joinedAt ? gt(message.sentAt, reader.joinedAt) : undefined
      )
    )
  const ids = new Set(authors.map((row) => row.id))
  await queueActivity(
    tx,
    members.filter((row) => row.id !== userId && ids.has(row.id)).map((row) => row.id),
    { kind: "conversation.changed", conversationId, sequence }
  )
}

export async function messageDetails<T extends { id: string; replyToSequence: number | null }>(
  database: Database,
  conversationId: string,
  userId: string,
  messages: T[],
  leftAt: Date | null
) {
  const targets = messages.flatMap((row) => (row.replyToSequence === null ? [] : [row.replyToSequence]))
  const originals = targets.length
    ? await database
        .select({ sequence: message.sequence, text: message.text, authorName: user.name })
        .from(message)
        .leftJoin(user, eq(user.id, message.authorUserId))
        .where(and(eq(message.conversationId, conversationId), inArray(message.sequence, targets)))
    : []
  const previews = new Map(
    originals.map(({ sequence, text, authorName }) => [
      sequence,
      { authorName, snippet: messageSnippet(decryptMessageText({ conversationId, sequence }, text), 120) }
    ])
  )
  const reactions = messages.length
    ? await database
        .select({
          messageId: messageReaction.messageId,
          emoji: messageReaction.emoji,
          count: count(),
          mine: sql<boolean>`bool_or(${messageReaction.userId} = ${userId})`
        })
        .from(messageReaction)
        .where(
          and(
            inArray(
              messageReaction.messageId,
              messages.map((row) => row.id)
            ),
            leftAt ? lt(messageReaction.createdAt, leftAt) : undefined
          )
        )
        .groupBy(messageReaction.messageId, messageReaction.emoji)
        .orderBy(messageReaction.emoji)
    : []
  const byMessage = Map.groupBy(reactions, (row) => row.messageId)
  return messages.map((row) => ({
    ...row,
    original: row.replyToSequence ? (previews.get(row.replyToSequence) ?? null) : null,
    reactions: (byMessage.get(row.id) ?? []).map(({ emoji, count, mine }) => ({ emoji, count, mine }))
  }))
}
