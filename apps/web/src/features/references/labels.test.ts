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
