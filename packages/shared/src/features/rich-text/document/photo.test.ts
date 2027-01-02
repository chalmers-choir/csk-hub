import { expect, test } from "bun:test"
import { postDocument } from "../../posts/post-document"
import { eventDocument } from "../../events/event-document"
import { photoIds, photoUrl } from "./photo"

test("only managed photo ids survive both document schemas, even with no words", () => {
  const fileId = crypto.randomUUID()
  for (const schema of [postDocument, eventDocument]) {
    const document = schema.normalize({
      type: "doc",
      content: [{ type: "photo", attrs: { fileId, src: "https://example.com", alt: "Concert" } }]
    })
    expect(photoIds(document)).toEqual([fileId])
    expect(document?.content?.[0]?.attrs).toEqual({ fileId, alt: "Concert" })
    expect(
      schema.normalize({ type: "doc", content: [{ type: "photo", attrs: { fileId: "https://example.com" } }] })
    ).toBeNull()
  }
  expect(photoUrl("https://example.com")).toBeNull()
  expect(photoUrl(fileId)).toBe(`/api/v1/content-photos/${fileId}`)
  expect(photoUrl(fileId, "small")).toBe(`/api/v1/content-photos/${fileId}?size=small`)
})
