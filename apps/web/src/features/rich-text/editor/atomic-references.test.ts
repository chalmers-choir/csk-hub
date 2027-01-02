import { describe, expect, test } from "bun:test"
import { createDocumentSchema, richText } from "@csk-hub/shared/features/rich-text/document"
import { mentionLink } from "@csk-hub/shared/features/references"
import { Editor } from "@tiptap/core"
import { registerDom } from "@test/dom"
import { AtomicReferences } from "./atomic-references"

registerDom()

const schema = createDocumentSchema([richText.links])
const event = "/events/31a4147b-7a47-4cb3-b8c0-65e143d3d432"
const post = "/news/31d00297-55dd-4541-92b6-7d1b70976fe0"
const profile = mentionLink("anna")
const before = "See "
const after = " tomorrow."

function editorWith(text: string, href: string) {
  return new Editor({
    element: document.createElement("div"),
    extensions: [...schema.extensions, AtomicReferences],
    content: {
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
    test(`Backspace deletes the whole ${href.split("/")[1]} reference`, () => {
      const editor = editorWith(text, href)
      editor.commands.setTextSelection(1 + before.length + text.length)
      expect(press(editor, "Backspace")).toBe(true)
      expect(editor.getText()).toBe(before + after)
      expect(editor.getJSON().content?.[0].content?.some((node) => node.marks?.length)).toBe(false)
      editor.destroy()
    })
  }

  test("Delete at the start of a reference and a partial selection both delete it whole", () => {
    const start = 1 + before.length
    for (const selection of [start, { from: start + 3, to: start + 8 }]) {
      const editor = editorWith(event, event)
      editor.commands.setTextSelection(selection)
      expect(press(editor, "Delete")).toBe(true)
      expect(editor.getText()).toBe(before + after)
      editor.destroy()
    }
  })

  test("preserves the native editing behaviour of a deliberately authored link label", () => {
    const editor = editorWith("Concert", event)
    editor.commands.setTextSelection(1 + before.length + "Concert".length)
    expect(press(editor, "Backspace")).not.toBe(true)
    editor.destroy()
  })

  test("mobile beforeinput deletes the full reference without relying on a keydown", () => {
    const editor = editorWith(event, event)
    editor.commands.setTextSelection(1 + before.length + event.length)
    const input = new InputEvent("beforeinput", { inputType: "deleteContentBackward", cancelable: true })
    const handled = editor.view.someProp("handleDOMEvents", (handlers) => handlers.beforeinput?.(editor.view, input))
    expect(handled).toBe(true)
    expect(input.defaultPrevented).toBe(true)
    expect(editor.getText()).toBe(before + after)
    editor.destroy()
  })

  test("repairs a native non-cancellable deletion within the hidden URL", () => {
    const editor = editorWith(event, event)
    const start = 1 + before.length
    editor.view.dispatch(editor.state.tr.delete(start + 4, start + 5))
    expect(editor.getText()).toBe(before + after)
    editor.destroy()
  })
})
