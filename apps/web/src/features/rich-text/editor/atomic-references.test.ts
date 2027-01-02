import { describe, expect, test } from "bun:test"
import { createDocumentSchema, richText } from "@csk-hub/shared/features/rich-text/document"
import { mentionLink } from "@csk-hub/shared/features/references"
import { Editor } from "@tiptap/core"
import { Plugin } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { registerDom } from "@test/dom"
import { AtomicReferences } from "./atomic-references"
import { fromEditorDocument, toEditorDocument } from "./reference-document"

registerDom()

const schema = createDocumentSchema([richText.links, richText.emphasis])
const event = "/events/31a4147b-7a47-4cb3-b8c0-65e143d3d432"
const post = "/news/31d00297-55dd-4541-92b6-7d1b70976fe0"
const profile = mentionLink("anna")
const before = "See "
const after = " tomorrow."
const start = 1 + before.length

function editorWith(text: string, href: string) {
  const document = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: before },
          { type: "text", text, marks: [{ type: "link", attrs: { href } }] },
          { type: "text", text: after }
        ]
      }
    ]
  }
  return new Editor({
    element: window.document.createElement("div"),
    extensions: [...schema.extensions, AtomicReferences],
    content: toEditorDocument(document, "")
  })
}

function press(editor: Editor, key: "Backspace" | "Delete") {
  return editor.view.someProp("handleKeyDown", (handler) =>
    handler(editor.view, new KeyboardEvent("keydown", { key, cancelable: true }))
  )
}

describe("deleting references in the rich-text editor", () => {
  for (const [text, href] of [
    [event, event],
    [post, post],
    ["@", profile]
  ]) {
    test(`one Backspace deletes the whole ${href.split("/")[1]} reference`, () => {
      const editor = editorWith(text, href)
      expect(editor.state.doc.nodeAt(start)?.nodeSize).toBe(1)
      expect(editor.view.dom.querySelector("[data-editor-reference]")?.getAttribute("contenteditable")).toBe("false")
      const stored = fromEditorDocument(editor.getJSON())
      expect(stored.content?.[0].content?.[1]).toEqual({
        type: "text",
        text,
        marks: [{ type: "link", attrs: { href } }]
      })
      editor.commands.setTextSelection(start + 1)
      expect(press(editor, "Backspace")).toBe(true)
      expect(editor.getText()).toBe(before + after)
      editor.destroy()
    })
  }

  test("Delete and mobile native deletion remove the entire node", () => {
    const editor = editorWith(event, event)
    editor.commands.setTextSelection(start)
    expect(press(editor, "Delete")).toBe(true)
    expect(editor.getText()).toBe(before + after)
    editor.destroy()
    const mobile = editorWith(event, event)
    mobile.view.dispatch(mobile.state.tr.delete(start, start + 1))
    expect(mobile.getText()).toBe(before + after)
    mobile.destroy()
  })

  test("mobile Backspace deletes the displayed label in a single cancellable input event", () => {
    const editor = editorWith(event, event)
    editor.registerPlugin(
      new Plugin({
        props: {
          decorations({ doc }) {
            return DecorationSet.create(doc, [
              Decoration.node(start, start + 1, {}, { referenceLabel: { "data-reference-title": "Concert" } })
            ])
          }
        }
      })
    )
    expect(editor.view.dom.querySelector("[data-editor-reference]")?.textContent).toBe("Concert")
    editor.commands.setTextSelection(start + 1)
    const input = new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true })
    expect(editor.view.someProp("handleDOMEvents", (handlers) => handlers.beforeinput?.(editor.view, input))).toBe(true)
    expect(input.defaultPrevented).toBe(true)
    expect(editor.getText()).toBe(before + after)
    editor.destroy()
  })

  test("preserves the native editing behaviour of a deliberately authored link label", () => {
    const editor = editorWith("Concert", event)
    editor.commands.setTextSelection(start + "Concert".length)
    expect(press(editor, "Backspace")).not.toBe(true)
    editor.destroy()
  })

  test("new canonical links become atoms and serialize back to the existing document schema", () => {
    const editor = editorWith("Concert", event)
    editor.commands.setTextSelection({ from: start, to: start + "Concert".length })
    editor.commands.insertContent([{ type: "text", text: event, marks: [{ type: "link", attrs: { href: event } }] }])
    expect(editor.state.doc.nodeAt(start)?.nodeSize).toBe(1)
    const stored = fromEditorDocument(editor.getJSON())
    expect(schema.normalize(stored)?.content?.[0].content?.[1].text).toBe(event)
    editor.destroy()
  })
})
