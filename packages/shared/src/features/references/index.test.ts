import { expect, test } from "bun:test"
import { postDocument } from "../posts/post-document"
import { eventDocument } from "../events/event-document"
import { createDocumentSchema, richText } from "../rich-text/document"
import {
  documentMentions,
  internalMember,
  internalPage,
  mentionedMember,
  mentionLink,
  mentionToken,
  messageParts
} from "./index"

const id = crypto.randomUUID()
const origin = "https://hub.example"
test("only canonical pages on this Hub resolve", () => {
  expect(internalPage(`${origin}/sv/events/${id}`, origin)).toEqual({ kind: "events", id })
  expect(internalPage(`/news/${id}`, origin)).toEqual({ kind: "posts", id })
  for (const url of [
    `${origin}.other/news/${id}`,
    `${origin}@other/news/${id}`,
    `${origin}/a/../news/${id}`,
    `${origin}/events/${id}?extra`,
    `${origin}/fr/news/${id}`,
    `${origin}/news/bad`,
    `//hub.example/events/${id}`,
    `${origin}/events/${id}/edit`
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
test("only a bare @ linked to a profile is a mention", () => {
  const linked = (text: string, href: string) => ({ type: "text", text, marks: [{ type: "link", attrs: { href } }] })
  expect(mentionedMember(linked("@", mentionLink("mem_1")))).toBe("mem_1")
  expect(mentionedMember(linked("our conductor", mentionLink("mem_1")))).toBeUndefined()
  expect(mentionedMember(linked("@", "/members/mem_1"))).toBeUndefined()
  expect(mentionedMember(linked("@", "https://other.example/members/mem_1#mention"))).toBeUndefined()
})

test("Message tokens keep surrounding punctuation, external links and ordinary @ text", () => {
  const member = crypto.randomUUID()
  const token = mentionToken(member)
  const text = `Hi ${token}, mail@example.org @[todo] (${origin}/events/${id}). https://outside.org/${token}`
  const parts = messageParts(text)
  expect(parts.map((part) => part.text).join("")).toBe(text)
  expect(parts.flatMap((part) => part.member ?? [])).toEqual([member])
  expect(parts.find((part) => part.href)?.href).toBe(`${origin}/events/${id}`)
})

test("ordinary profile links are internal navigation, not mentions", () => {
  const profile = `/members/${id}`
  expect(internalMember(profile, origin)).toBe(id)
  expect(internalMember(`${origin}/sv${profile}`, origin)).toBe(id)
  expect(internalMember(`${origin}.other${profile}`, origin)).toBeNull()
  expect(internalMember(`${origin}${profile}#mention`, origin)).toBeNull()
  expect(internalMember(`${profile}/edit`, origin)).toBeNull()
  const text = `See ${profile}, /news/${id} and ${origin}/sv${profile}.`
  expect(
    messageParts(text)
      .map((part) => part.text)
      .join("")
  ).toBe(text)
  expect(messageParts(text).flatMap((part) => part.member ?? [])).toEqual([])
  expect(messageParts(text).flatMap((part) => part.href ?? [])).toEqual([
    profile,
    `/news/${id}`,
    `${origin}/sv${profile}`
  ])
})

test("deterministic demo User IDs are recognized as Message mentions too", () => {
  const member = "csk-seed-singer-020"
  const text = `Hej ${mentionToken(member)}! @[todo]`
  expect(messageParts(text).flatMap((part) => part.member ?? [])).toEqual([member])
  expect(
    messageParts(text)
      .map((part) => part.text)
      .join("")
  ).toBe(text)
})
