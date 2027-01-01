import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { and, eq, sql } from "drizzle-orm"
import { conversation, message, messageReaction } from "@/core/db/schema/messaging"
import type { ConnectActivityBroker } from "@/core/realtime/broker"
import { publishTyping } from "@/core/realtime/typing"
import { activeConversationUsers, queueConversationActivity } from "../activity"
import { lockGroupConversation, requireActiveGroupMember } from "../group-conversations"
import type { MessagingContext } from "../model/context"
import { resolveActiveDirectCounterpart } from "./direct-recipient"

export async function changeReaction(
  { database, authorize }: MessagingContext,
  { conversationId, messageId, emoji }: { conversationId: string; messageId: string; emoji: Reaction | null }
) {
  return database.transaction(async (tx) => {
    const { userId } = await authorize({ action: "app.access" }, tx)
    const [target] = await tx
      .select({ kind: conversation.kind })
      .from(conversation)
      .where(eq(conversation.id, conversationId))
    if (!target) throw new MessagingAccessError("conversation-unavailable")
    if (target.kind === "group") {
      await lockGroupConversation(tx, conversationId)
      await requireActiveGroupMember(tx, conversationId, userId)
    } else await resolveActiveDirectCounterpart(tx, conversationId, userId)

    const [original] = await tx
      .select({ sequence: message.sequence })
      .from(message)
      .where(and(eq(message.id, messageId), eq(message.conversationId, conversationId)))
    if (!original) throw new MessagingAccessError("conversation-unavailable")
    if (emoji === null) {
      await tx
        .delete(messageReaction)
        .where(and(eq(messageReaction.messageId, messageId), eq(messageReaction.userId, userId)))
    } else {
      // Use the time after the Conversation lock, even when this transaction began before someone left.
      const createdAt = sql`clock_timestamp()`
      await tx
        .insert(messageReaction)
        .values({ messageId, userId, emoji, createdAt })
        .onConflictDoUpdate({ target: [messageReaction.messageId, messageReaction.userId], set: { emoji, createdAt } })
    }
    await queueConversationActivity(tx, conversationId, undefined, original.sequence)
  })
}

export async function signalTyping(
  { database, authorize }: MessagingContext,
  conversationId: string,
  connect?: ConnectActivityBroker
) {
  const { userId } = await authorize({ action: "app.access" })
  const members = await activeConversationUsers(database, conversationId)
  if (!members.some((row) => row.id === userId)) throw new MessagingAccessError("conversation-send-forbidden")
  const recipients = members.filter((row) => row.id !== userId).map((row) => row.id)
  if (connect && recipients.length) {
    // Typing is best effort. Redis downtime should never interrupt composing or sending.
    await publishTyping(connect, userId, conversationId, recipients).catch(() => undefined)
  }
}
