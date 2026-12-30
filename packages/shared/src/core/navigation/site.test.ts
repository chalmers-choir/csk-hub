import { describe, expect, test } from "bun:test"
import { avatarFileId, avatarUrl, conversationPath } from "./site"

describe("server links", () => {
  test("encodes opaque Conversation IDs as a single path segment", () => {
    expect(conversationPath("conversation-1")).toBe("/messages/conversation-1")
    expect(conversationPath("id/with?query#fragment")).toBe("/messages/id%2Fwith%3Fquery%23fragment")
  })
})

describe("managed avatar URLs", () => {
  const origin = "https://hub.example.test"
  const member = "member-1"
  const file = "b742f2e8-b754-4bd5-94b7-8616c54c62c0"
  const url = avatarUrl(origin, member, file)
  test("recognizes only the exact versioned URL for the expected member and origin", () => {
    expect(avatarFileId(url, member, origin)).toBe(file)
    for (const untrusted of [
      null,
      `/api/v1/members/${member}/avatar/${file}`,
      `${url}?download=true`,
      `${url}#fragment`,
      avatarUrl("https://other.example.test", member, file),
      avatarUrl(origin, "other-member", file),
      url.replace("https://", "https://name@"),
      url.replace(file, "not-a-file-id")
    ])
      expect(avatarFileId(untrusted, member, origin)).toBeNull()
  })
})
