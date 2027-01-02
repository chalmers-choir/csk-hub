import type { AffectedReads } from "@/core/realtime/ActivityConnection"
import { tabId } from "@/core/realtime/tab"
import { discussionQuery } from "@/features/comments/queries"
import { eventListReads, eventsQueryKey, singleEventReads } from "@/features/events/queries"
import {
  conversationsQueryKey,
  refreshConversationMessages,
  refreshConversationReadPositions,
  refreshConversationSummaries,
  refreshMessageReactions
} from "@/features/messaging/queries"
import {
  latestUnreadPostsQueryKey,
  newsFeedQueryKey,
  postsQueryKey,
  postUnreadQueryKey
} from "@/features/posts/queries"

/**
 * The cached reads each real-time change affects. `unread.changed` is about Conversations.
 * `notification.created` only shows its toast.
 */
export const affectedReads: AffectedReads = (change, client) => {
  const { kind, conversationId, sequence, eventId, discussion, sourceTab } = change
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
  // Only a reaction names a Message. The inbox doesn't show reactions.
  if (kind === "conversation.changed" && conversationId && sequence !== undefined) {
    void refreshMessageReactions(client, conversationId, sequence)
    return []
  }
  if (kind === "message.created" || kind === "conversation.changed" || kind === "unread.changed")
    return [conversationsQueryKey]
  if (kind === "posts.unread.changed") return [postUnreadQueryKey, newsFeedQueryKey, latestUnreadPostsQueryKey]
  if (kind === "posts.changed") return [postsQueryKey]
  // The lists don't show who has signed up.
  if (kind === "events.registrations.changed" && eventId) return singleEventReads(eventId)
  if (kind === "events.changed" && eventId) return [...eventListReads, ...singleEventReads(eventId)]
  if (kind === "events.changed") return [eventsQueryKey]
  const ownChange = sourceTab !== undefined && sourceTab === tabId
  if (kind === "discussion.changed" && discussion && !ownChange) return [discussionQuery(discussion).queryKey]
  return []
}
