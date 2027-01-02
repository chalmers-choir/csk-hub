import { REACTIONS } from "@csk-hub/shared/shared/reactions"
import { and, count, eq, inArray, lt, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { message, messageReaction } from "@/core/db/schema/messaging"
import { messageSnippet } from "../../activity/message-snippet"
import { decryptMessageText } from "../../model/message-text"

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
      { authorName, snippet: quote(decryptMessageText({ conversationId, sequence }, text)) }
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
    : []
  const inMenuOrder = reactions.toSorted((a, b) => REACTIONS.indexOf(a.emoji) - REACTIONS.indexOf(b.emoji))
  const byMessage = Map.groupBy(inMenuOrder, (row) => row.messageId)
  return messages.map((row) => ({
    ...row,
    original: row.replyToSequence ? (previews.get(row.replyToSequence) ?? null) : null,
    reactions: (byMessage.get(row.id) ?? []).map(({ emoji, count, mine }) => ({ emoji, count, mine }))
  }))
}

/** The start of a quoted Message, without the half of a mention that the cut may leave. */
function quote(text: string) {
  return messageSnippet(text, 120).replace(/@\[[^\]]*…$/u, "…")
}
