import { describe, expect, test } from "bun:test"
import { toInboxConversations } from "./view-model"

describe("Messages inbox", () => {
  test("orders Direct Conversations by their latest visible Message and exposes unread counts", () => {
    const conversations = toInboxConversations([
      {
        conversationId: "older",
        otherMemberId: "ada",
        otherMemberName: "Ada",
        otherMemberBanned: false,
        latestMessageText: "Earlier message",
        latestMessageSentAt: new Date("2026-09-01T09:00:00Z"),
        unreadCount: 1
      },
      {
        conversationId: "newer",
        otherMemberId: "bea",
        otherMemberName: "Bea",
        otherMemberBanned: false,
        latestMessageText: "Most recent message",
        latestMessageSentAt: new Date("2026-09-02T09:00:00Z"),
        unreadCount: 3
      }
    ])

    expect(conversations).toEqual([
      {
        kind: "direct",
        id: "newer",
        otherMemberProfileId: "bea",
        otherMemberName: "Bea",
        preview: "Most recent message",
        sentAt: new Date("2026-09-02T09:00:00Z"),
        unreadCount: 3,
        canSend: true
      },
      {
        kind: "direct",
        id: "older",
        otherMemberProfileId: "ada",
        otherMemberName: "Ada",
        preview: "Earlier message",
        sentAt: new Date("2026-09-01T09:00:00Z"),
        unreadCount: 1,
        canSend: true
      }
    ])
  })

  test("retains an erased counterpart as a read-only conversation for the screen to localize", () => {
    const [erased] = toInboxConversations([
      {
        conversationId: "erased",
        otherMemberId: null,
        otherMemberName: null,
        otherMemberBanned: null,
        latestMessageText: "Retained history",
        latestMessageSentAt: new Date("2026-09-02T09:00:00Z"),
        unreadCount: 0
      }
    ])

    expect(erased).toMatchObject({ otherMemberProfileId: null, otherMemberName: null, canSend: false })
  })

  test("makes a deactivated counterpart read-only before the member opens the thread", () => {
    const [deactivated] = toInboxConversations([
      {
        conversationId: "deactivated",
        otherMemberId: "bea",
        otherMemberName: "Bea",
        otherMemberBanned: true,
        latestMessageText: "Retained history",
        latestMessageSentAt: new Date("2026-09-02T09:00:00Z"),
        unreadCount: 0
      }
    ])

    expect(deactivated).toMatchObject({ otherMemberName: "Bea", canSend: false })
  })
})
