import { expect, test } from "bun:test"
import { mentionLink } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { postPreview, postPreviewReferences } from "./post-preview"

const preview = (document: RichTextDocument) =>
  postPreview(
    document,
    (id) => `@name of ${id}`,
    ({ kind }) => (kind === "events" ? "Concert" : "News")
  )

test("a preview names the mentioned member, never their ID or a bare @", () => {
  const mention = { type: "text", text: "@", marks: [{ type: "link", attrs: { href: mentionLink("ada") } }] }
  const content = [{ type: "text", text: "Ask " }, mention, { type: "text", text: " first" }]
  expect(preview({ type: "doc", content: [{ type: "paragraph", content }] })).toBe("Ask @name of ada first")
})

test("post previews preserve words across blocks and inline formatting", () => {
  expect(
    preview({
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "Concert" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bring " },
            { type: "text", text: "black clothes", marks: [{ type: "bold" }] },
            { type: "text", text: "." }
          ]
        },
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Water" }] }] }]
        }
      ]
    })
  ).toBe("Concert Bring black clothes. Water")
})

test("long previews are bounded without splitting emoji", () => {
  expect(
    preview({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "😀".repeat(500) }] }] })
  ).toBe(`${"😀".repeat(450)}…`)
})

test("post previews show the resolved page title and keep an authored link label", () => {
  const href = `/events/${crypto.randomUUID()}`
  const content = [
    { type: "text", text: href, marks: [{ type: "link", attrs: { href } }] },
    { type: "text", text: " and " },
    { type: "text", text: "details", marks: [{ type: "link", attrs: { href } }] }
  ]
  expect(preview({ type: "doc", content: [{ type: "paragraph", content }] })).toBe("Concert and details")
})

test("preview labels are collected only from the reachable normalized prefix", () => {
  const id = crypto.randomUUID()
  const href = `/events/${id}`
  const reference = { type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }
  const doc = (text: string): RichTextDocument => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }, reference] }]
  })
  expect(postPreviewReferences(doc("x".repeat(451)))).toEqual([])
  expect(postPreviewReferences(doc("x".repeat(449)))).toEqual([{ kind: "events", id }])
  expect(postPreviewReferences(doc(`${"   ".repeat(200)}visible `))).toEqual([{ kind: "events", id }])
})
