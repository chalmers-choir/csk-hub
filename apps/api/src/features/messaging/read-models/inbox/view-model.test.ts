import { describe, expect, test } from "bun:test"
import { avatarUrl } from "@csk-hub/shared/shared/avatar-url"
import { toInboxConversations } from "./view-model"

describe("Messages inbox", () => {
  test("orders Direct Conversations by their latest visible Message and exposes unread counts", () => {
    const conversations = toInboxConversations([
      {
        conversationId: "older",
        otherMemberId: "ada",
        otherMemberName: "Ada",
        otherMemberImage: null,
        otherMemberBanned: false,
        latestMessageText: "Earlier message",
        latestMessageSentAt: new Date("2026-09-01T09:00:00Z"),
        unreadCount: 1
      },
      {
        conversationId: "newer",
        otherMemberId: "bea",
        otherMemberName: "Bea",
        otherMemberImage: null,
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
        otherMemberImage: null,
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
        otherMemberImage: null,
        preview: "Earlier message",
        sentAt: new Date("2026-09-01T09:00:00Z"),
        unreadCount: 1,
        canSend: true
      }
    ])
  })

  test("exposes only the authorized counterpart's managed avatar", () => {
    const image = avatarUrl("https://hub.test", "ada", crypto.randomUUID())
    const row = {
      conversationId: "conversation",
      otherMemberId: "ada",
      otherMemberName: "Ada",
      otherMemberImage: image,
      otherMemberBanned: false,
      latestMessageText: "Message",
      latestMessageSentAt: new Date(),
      unreadCount: 0
    }
    expect(toInboxConversations([row])[0].otherMemberImage).toBe(image)
    expect(toInboxConversations([{ ...row, otherMemberId: "bea" }])[0].otherMemberImage).toBeNull()
    expect(toInboxConversations([{ ...row, otherMemberBanned: true }])[0].otherMemberImage).toBeNull()
    expect(toInboxConversations([{ ...row, otherMemberId: null }])[0].otherMemberImage).toBeNull()
  })
  test("retains an erased counterpart as a read-only conversation for the screen to localize", () => {
    const [erased] = toInboxConversations([
      {
        conversationId: "erased",
        otherMemberId: null,
        otherMemberName: null,
        otherMemberImage: null,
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
        otherMemberImage: null,
        otherMemberBanned: true,
        latestMessageText: "Retained history",
        latestMessageSentAt: new Date("2026-09-02T09:00:00Z"),
        unreadCount: 0
      }
    ])

    expect(deactivated).toMatchObject({ otherMemberName: "Bea", canSend: false })
  })
})
