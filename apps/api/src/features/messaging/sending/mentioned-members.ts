import { MessagingAccessError } from "@csk-hub/shared/features/messaging/model/messaging-error"
import { messageParts } from "@csk-hub/shared/features/references"
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { directConversation, groupMembership } from "@/core/db/schema/messaging"

/**
 * A Message may mention only the Conversation's own members. Call with the Conversation locked, so that
 * nobody leaves in between. What names no User at all is just text.
 */
export async function requireMentionsInConversation(tx: Transaction, conversationId: string, text: string) {
  const mentioned = messageParts(text).flatMap(({ member }) => member ?? [])
  if (mentioned.length === 0) return

  const [outsider] = await tx
    .select({ id: user.id })
    .from(user)
    .where(and(inArray(user.id, mentioned), notInArray(user.id, await participantIds(tx, conversationId))))
    .limit(1)
  if (outsider) throw new MessagingAccessError("mention-outside-conversation")
}

async function participantIds(tx: Transaction, conversationId: string) {
  const [pair] = await tx
    .select({ first: directConversation.firstMemberId, second: directConversation.secondMemberId })
    .from(directConversation)
    .where(eq(directConversation.conversationId, conversationId))
  if (pair) return [pair.first, pair.second].filter((id) => id !== null)

  const members = await tx
    .select({ id: groupMembership.userId })
    .from(groupMembership)
    .where(and(eq(groupMembership.conversationId, conversationId), isNull(groupMembership.leftAt)))
  return members.map(({ id }) => id)
}
