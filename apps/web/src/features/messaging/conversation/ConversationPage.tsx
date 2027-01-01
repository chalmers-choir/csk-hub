import { ConversationScreen } from "./ConversationScreen"

/**
 * `/messages/$conversationId`. Keyed by the Conversation, so switching to another one mounts a fresh screen: its
 * scroller opens at the newest Message, not where the previous Conversation was left.
 */
export function ConversationPage({ conversationId }: { conversationId: string }) {
  return <ConversationScreen key={conversationId} conversationId={conversationId} />
}
