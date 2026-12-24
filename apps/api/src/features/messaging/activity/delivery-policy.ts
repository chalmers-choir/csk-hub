import type { ActivityDeliveryPolicy } from "@/core/realtime/delivery-access"
import { canReceiveConversationActivity, hasOpenedMessage, withMessageText } from "./events"

export const conversationActivityPolicy: ActivityDeliveryPolicy = {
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
