import { expect, test } from "bun:test"
import { mentionLink } from "@csk-hub/shared/features/references"
import { documentReferences, shortReferenceTitle } from "./labels"

test("only raw internal links and mention tokens need a live label", () => {
  const id = crypto.randomUUID()
  const href = `/events/${id}`
  const linked = (text: string, href: string) => ({ type: "text", text, marks: [{ type: "link", attrs: { href } }] })
  const doc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [linked(href, href), linked(href, href), linked("My own words", href), linked("@", mentionLink("ada"))]
      }
    ]
  }
  expect(documentReferences(doc, "https://hub.example")).toEqual([
    { kind: "events", id },
    { kind: "members", id: "ada" }
  ])
  expect(shortReferenceTitle("Short title")).toBe("Short title")
  expect(shortReferenceTitle("😀".repeat(70))).toBe(`${"😀".repeat(63)}…`)
})

test("detail cards resolve a standalone authored label, previews keep it unchanged", () => {
  const id = crypto.randomUUID()
  const href = `/events/${id}`
  const document = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "My own words", marks: [{ type: "link", attrs: { href } }] }]
      }
    ]
  }
  expect(documentReferences(document, "https://hub.example")).toEqual([])
  expect(documentReferences(document, "https://hub.example", true)).toEqual([{ kind: "events", id }])
})
