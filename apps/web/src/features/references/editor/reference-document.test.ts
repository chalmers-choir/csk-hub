import { expect, test } from "bun:test"
import { Schema } from "@tiptap/pm/model"
import { mentionToken } from "@csk-hub/shared/features/references"
import { referenceBody, referenceDocument } from "./reference-document"

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    text: { group: "inline" },
    messageReference: {
      inline: true,
      group: "inline",
      atom: true,
      attrs: { token: {}, id: {}, kind: {}, label: { default: null } }
    }
  }
})
const origin = "https://hub.example"

test("plain messages round trip, including consecutive blank lines and literal markup", () => {
  for (const text of ["", "Hello  world", "\n\nHello\n\n!", "literal <b>text</b> and @[todo]", "a\n"]) {
    expect(referenceBody(schema.nodeFromJSON(referenceDocument(text, origin)))).toBe(text)
  }
})

test("atomic references serialize exactly to existing tokens, never their labels", () => {
  const id = crypto.randomUUID()
  const member = mentionToken(id)
  const event = `${origin}/events/${id}`
  const external = `https://external.example/events/${id}`
  const text = `Hello ${member} and ${event}\n${external}!`
  const document = referenceDocument(text, origin)
  const references = document.content?.[0].content?.filter((node) => node.type === "messageReference") ?? []
  expect(references.map((node) => node.attrs?.token)).toEqual([member, event])
  for (const node of references) if (node.attrs) node.attrs.label = "Renamed later"
  const model = schema.nodeFromJSON(document)
  expect(referenceBody(model)).toBe(text)
  expect(model.firstChild?.child(1).nodeSize).toBe(1)
  expect(model.firstChild?.child(3).nodeSize).toBe(1)
})
