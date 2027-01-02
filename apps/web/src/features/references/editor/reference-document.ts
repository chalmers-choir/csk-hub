import { internalPage, messageParts } from "@csk-hub/shared/features/references"
import type { JSONContent } from "@tiptap/core"
import type { Node as ProseNode } from "@tiptap/pm/model"

export function referenceDocument(value: string, origin: string): JSONContent {
  return {
    type: "doc",
    content: value.split("\n").map((line) => ({
      type: "paragraph",
      content: messageParts(line).map((part) => {
        const target = part.member ? { kind: "members", id: part.member } : part.href && internalPage(part.href, origin)
        return target
          ? { type: "messageReference", attrs: { ...target, token: part.text } }
          : { type: "text", text: part.text }
      })
    }))
  }
}

export function referenceBody(doc: ProseNode) {
  return doc.textBetween(0, doc.content.size, "\n", (node) => String(node.attrs.token ?? ""))
}
