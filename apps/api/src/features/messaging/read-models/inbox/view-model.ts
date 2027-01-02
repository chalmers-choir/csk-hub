import { avatarFileId } from "@csk-hub/shared/shared/avatar-url"
import { canReceiveDirectMessages } from "../../model/direct-conversation"

export type InboxConversationRow = {
  conversationId: string
  otherMemberId: string | null
  otherMemberName: string | null
  otherMemberImage: string | null
  otherMemberBanned: boolean | null
  latestMessageText: string
  latestMessageSentAt: Date
  unreadCount: number
}

export type InboxConversation = {
  kind: "direct"
  id: string
  otherMemberProfileId: string | null
  otherMemberName: string | null
  otherMemberImage: string | null
  preview: string
  sentAt: Date
  unreadCount: number
  canSend: boolean
}

export function toInboxConversations(rows: readonly InboxConversationRow[]): InboxConversation[] {
  return rows
    .map((row) => ({
      kind: "direct" as const,
      id: row.conversationId,
      otherMemberProfileId: row.otherMemberBanned ? null : row.otherMemberId,
      otherMemberName: row.otherMemberName,
      otherMemberImage:
        !row.otherMemberBanned && row.otherMemberId && avatarFileId(row.otherMemberImage, row.otherMemberId)
          ? row.otherMemberImage
          : null,
      preview: row.latestMessageText,
      sentAt: row.latestMessageSentAt,
      unreadCount: Number(row.unreadCount),
      canSend: canReceiveDirectMessages({
        exists: Boolean(row.otherMemberId),
        banned: row.otherMemberBanned ?? false
      })
    }))
    .sort((first, second) => second.sentAt.getTime() - first.sentAt.getTime())
}
