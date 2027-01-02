import type { ActivityDeliveryPolicy } from "@/core/realtime/delivery-access"
import { activeConversationUsers, canReceiveConversationActivity, hasOpenedMessage, withMessageText } from "./events"

export const conversationActivityPolicy: ActivityDeliveryPolicy = {
  async canSeeTyping(database, conversationId, sender, recipient) {
    if (sender === recipient) return false
    const participants = await activeConversationUsers(database, conversationId, [sender, recipient])
    return participants.length === 2
  },
  async canDeliver(database, delivery) {
    const conversationId = delivery.change.conversationId
    return !conversationId || canReceiveConversationActivity(database, delivery.userId, conversationId)
  },
  async isAlreadyOpened(database, delivery) {
    const { conversationId, sequence } = delivery.change
    return delivery.change.kind === "message.created" && conversationId && sequence
      ? hasOpenedMessage(database, delivery.userId, conversationId, sequence)
      : false
  },
  withContent: withMessageText
}
