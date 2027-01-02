import { expect, test } from "bun:test"
import { postDocument } from "../posts/post-document"
import { eventDocument } from "../events/event-document"
import { createDocumentSchema, richText } from "../rich-text/document"
import { documentMentions, internalPage, mentionLink, messageParts } from "./index"

const id = crypto.randomUUID()
const origin = "https://hub.example"
test("only canonical pages on this Hub resolve", () => {
  expect(internalPage(origin + "/sv/events/" + id, origin)).toEqual({ kind: "events", id })
  expect(internalPage("/news/" + id, origin)).toEqual({ kind: "posts", id })
  for (const url of [
    origin + ".other/news/" + id,
    origin + "@other/news/" + id,
    origin + "/a/../news/" + id,
    origin + "/events/" + id + "?extra",
    origin + "/fr/news/" + id,
    origin + "/news/bad",
    "//hub.example/events/" + id,
    origin + "/events/" + id + "/edit"
  ]) {
    expect(internalPage(url, origin)).toBeNull()
  }
})
test("reference-only documents survive a save by an older links-only editor", () => {
  const old = createDocumentSchema([richText.links])
  const href = mentionLink("mem_1")
  const value = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "@", marks: [{ type: "link", attrs: { href } }] }] }]
  }
  for (const schema of [eventDocument, postDocument]) {
    const normalized = schema.normalize(value)
    const saved = old.parse(JSON.stringify(normalized))
    expect(schema.normalize(saved)).toEqual(normalized)
    expect([...documentMentions(saved)]).toEqual(["mem_1"])
  }
})
test("Message tokens keep surrounding punctuation, external links and ordinary @ text", () => {
  const text = "Hi @[abc_1], mail@example.org (" + origin + "/events/" + id + "). https://outside.org/@[abc_2]"
  const parts = messageParts(text)
  expect(parts.map((part) => part.text).join("")).toBe(text)
  expect(parts.flatMap((part) => part.member ?? [])).toEqual(["abc_1"])
  expect(parts.find((part) => part.href)?.href).toBe(origin + "/events/" + id)
})
