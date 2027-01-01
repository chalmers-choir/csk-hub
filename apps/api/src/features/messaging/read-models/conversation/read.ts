import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { and, eq, lt } from "drizzle-orm"
import { conversation, conversationReadState, directConversation, groupMembership } from "@/core/db/schema/messaging"
import { queueActivity } from "@/core/realtime/outbox"
import { acknowledgeConversationActivity } from "../../activity"
import { canViewGroupSequence } from "../../group-conversations/access"
import type { MessagingContext } from "../../model/context"
import { getDirectCounterpartId } from "../../model/direct-conversation"
import { verifiesReadToken } from "./read-token"
import { queueReadReceipts } from "./receipts"

export async function markConversationRead(
  context: MessagingContext,
  { conversationId, sequence, token }: { conversationId: string; sequence: number; token: string }
): Promise<boolean> {
  const { database, authorize } = context
  return database.transaction(async (tx) => {
    const { userId } = await authorize({ action: "app.access" }, tx)
    if (!Number.isInteger(sequence) || sequence < 1 || !verifiesReadToken(token, conversationId, userId, sequence))
      throw new MessagingAccessError("read-position-invalid")

    // Conversation kind is immutable; resolving it must not contend with sends.
    const [target] = await tx
      .select({ kind: conversation.kind })
      .from(conversation)
      .where(eq(conversation.id, conversationId))
      .limit(1)
    if (target?.kind === "group") {
      // Freeze this member's departure cutoff without locking the send sequence.
      const [membership] = await tx
        .select({ visibleThrough: groupMembership.historyVisibleThroughSequence })
        .from(groupMembership)
        .where(and(eq(groupMembership.conversationId, conversationId), eq(groupMembership.userId, userId)))
        .for("share")
        .limit(1)
      if (!membership || !canViewGroupSequence(sequence, membership.visibleThrough))
        throw new MessagingAccessError("conversation-view-forbidden")
    } else {
      const [pair] = await tx
        .select({ firstMemberId: directConversation.firstMemberId, secondMemberId: directConversation.secondMemberId })
        .from(directConversation)
        .where(eq(directConversation.conversationId, conversationId))
        .limit(1)
      if (!pair || getDirectCounterpartId(pair, userId) === undefined)
        throw new MessagingAccessError("conversation-view-forbidden")
    }
    const [previous] = await tx
      .select({ sequence: conversationReadState.lastReadSequence })
      .from(conversationReadState)
      .where(and(eq(conversationReadState.conversationId, conversationId), eq(conversationReadState.userId, userId)))
      .for("update")
    const moved = await tx
      .update(conversationReadState)
      .set({ lastReadSequence: sequence })
      .where(
        and(
          eq(conversationReadState.conversationId, conversationId),
          eq(conversationReadState.userId, userId),
          lt(conversationReadState.lastReadSequence, sequence)
        )
      )
      .returning({ lastReadSequence: conversationReadState.lastReadSequence })
    await acknowledgeConversationActivity(tx, userId, conversationId, sequence)
    if (moved.length) {
      await queueActivity(tx, [userId], { kind: "unread.changed", sequence })
      await queueReadReceipts(tx, conversationId, userId, previous.sequence, sequence)
    }
    return moved.length > 0
  })
}
