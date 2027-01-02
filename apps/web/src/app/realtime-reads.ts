import type { AffectedReads } from "@/core/realtime/ActivityConnection"
import { eventsQueryKey } from "@/features/events/queries"
import {
  conversationQuery,
  conversationsQueryKey,
  refreshConversationMessages,
  refreshConversationReadPositions,
  refreshConversationSummaries
} from "@/features/messaging/queries"
import {
  latestUnreadPostsQueryKey,
  newsFeedQueryKey,
  postsQueryKey,
  postUnreadQueryKey
} from "@/features/posts/queries"

/**
 * The cached reads each real-time change affects. `unread.changed` is either feature's unread
 * state: the Conversations, and the News count and the feed's unread marks.
 * `notification.created` only shows its toast.
 */
export const affectedReads: AffectedReads = ({ kind, conversationId, sequence }, client) => {
  if (kind === "message.created" && conversationId && sequence !== undefined) {
    refreshConversationSummaries(client)
    void refreshConversationMessages(client, conversationId, sequence)
    return []
  }
  // A read marker carries the Message sequence it acknowledged and only affects summaries.
  if (kind === "unread.changed" && sequence !== undefined) {
    refreshConversationSummaries(client)
    return []
  }
  if (kind === "conversation.receipts.changed" && conversationId) {
    void refreshConversationReadPositions(client, conversationId)
    return []
  }
  if (kind === "conversation.changed" && conversationId && sequence !== undefined)
    return [conversationQuery(conversationId).queryKey]
  if (kind === "message.created" || kind === "conversation.changed") return [conversationsQueryKey]
  if (kind === "unread.changed")
    return [conversationsQueryKey, postUnreadQueryKey, newsFeedQueryKey, latestUnreadPostsQueryKey]
  if (kind === "posts.changed") return [postsQueryKey]
  if (kind === "events.changed") return [eventsQueryKey]
  return []
}
