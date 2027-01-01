import { expect, test } from "bun:test"
import { postPreview } from "./post-preview"

test("post previews preserve words across blocks and inline formatting", () => {
  expect(
    postPreview({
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
    postPreview({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "😀".repeat(500) }] }] })
  ).toBe(`${"😀".repeat(450)}…`)
})
