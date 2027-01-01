import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { and, eq, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { conversation, conversationReadState, message } from "@/core/db/schema/messaging"
import { queueMessageActivity } from "../activity"
import { decryptMessageText, encryptMessageText } from "../model/message-text"

/** The caller establishes permission to send. */
type AppendMessageInput = {
  conversationId: string
  authorUserId: string
  replyToSequence?: number
  text: string
  idempotencyKey: string
}

async function lockSendIntent(tx: Transaction, input: Pick<AppendMessageInput, "authorUserId" | "idempotencyKey">) {
  // A retry uses the same key. Locking that key means two concurrent retries become one result,
  // even if a buggy client sends them to different Conversations.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${input.authorUserId}:${input.idempotencyKey}`}))`)
}

async function lockConversation(tx: Transaction, conversationId: string) {
  // One Conversation row is the queue for its Messages. This lock keeps sequence allocation in
  // order, while sends in every other Conversation can continue normally.
  await tx.select({ id: conversation.id }).from(conversation).where(eq(conversation.id, conversationId)).for("update")
}

async function findPreviousSend(tx: Transaction, input: AppendMessageInput) {
  const [retry] = await tx
    .select({
      id: message.id,
      conversationId: message.conversationId,
      sequence: message.sequence,
      replyToSequence: message.replyToSequence,
      text: message.text
    })
    .from(message)
    .where(and(eq(message.authorUserId, input.authorUserId), eq(message.idempotencyKey, input.idempotencyKey)))
    .limit(1)

  if (
    retry &&
    (retry.conversationId !== input.conversationId ||
      retry.replyToSequence !== (input.replyToSequence ?? null) ||
      decryptMessageText(retry, retry.text) !== input.text)
  ) {
    throw new MessagingAccessError("idempotency-key-reused")
  }

  if (!retry) return undefined
  return { id: retry.id, conversationId: retry.conversationId, sequence: retry.sequence }
}

/**
 * Appends a Message and advances the author's read position atomically.
 *
 * This is the persistence seam for every way of sending a Message. The caller supplies an active
 * transaction and has already established that the author may send in the Conversation.
 */
export async function appendMessage(
  tx: Transaction,
  input: AppendMessageInput,
  authorizeWhileLocked?: () => Promise<void>
) {
  await lockSendIntent(tx, input)
  await lockConversation(tx, input.conversationId)
  await authorizeWhileLocked?.()

  const retry = await findPreviousSend(tx, input)
  if (retry) return { ...retry, created: false }

  if (input.replyToSequence !== undefined) {
    const [original] = await tx
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.conversationId, input.conversationId), eq(message.sequence, input.replyToSequence)))
    if (!original) throw new MessagingAccessError("conversation-unavailable")
  }

  const [allocated] = await tx
    .update(conversation)
    .set({
      nextMessageSequence: sql`${conversation.nextMessageSequence} + 1`,
      updatedAt: new Date()
    })
    .where(eq(conversation.id, input.conversationId))
    .returning({ sequence: sql<number>`${conversation.nextMessageSequence} - 1` })

  if (!allocated) throw new Error("Message sequence allocation did not return a record.")

  const { sequence } = allocated
  const position = { conversationId: input.conversationId, sequence }
  const [created] = await tx
    .insert(message)
    .values({ ...input, sequence, text: encryptMessageText(position, input.text) })
    .returning({ id: message.id, conversationId: message.conversationId, sequence: message.sequence })

  if (!created) throw new Error("Message creation did not return a record.")

  // Sending is treated as reading through the new Message. Advancing to its sequence therefore
  // also marks any earlier, unseen Messages from the other member as read for unread-count purposes.
  await tx
    .update(conversationReadState)
    .set({ lastReadSequence: sequence })
    .where(
      and(
        eq(conversationReadState.conversationId, input.conversationId),
        eq(conversationReadState.userId, input.authorUserId)
      )
    )

  await queueMessageActivity(tx, { ...position, authorUserId: input.authorUserId })
  return { ...created, created: true }
}
