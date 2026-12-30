import { describe, expect, test } from "bun:test"
import { conversationPath } from "./site"

describe("server links", () => {
  test("encodes opaque Conversation IDs as a single path segment", () => {
    expect(conversationPath("conversation-1")).toBe("/messages/conversation-1")
    expect(conversationPath("id/with?query#fragment")).toBe("/messages/id%2Fwith%3Fquery%23fragment")
  })
})
