import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { nodeReference } from "@/features/references"

export const referenceNode = "editorReference"

export function toEditorDocument(node: RichTextDocument, origin: string): RichTextDocument {
  if (nodeReference(node, origin)) {
    return {
      type: referenceNode,
      attrs: { text: node.text, link: node.marks?.find(({ type }) => type === "link")?.attrs },
      marks: node.marks?.filter(({ type }) => type !== "link")
    }
  }
  return node.content ? { ...node, content: node.content.map((child) => toEditorDocument(child, origin)) } : node
}

/** Only the editor knows about the atomic node; the saved document continues to contain ordinary links. */
export function fromEditorDocument(node: RichTextDocument): RichTextDocument {
  if (node.type === referenceNode) {
    return {
      type: "text",
      text: node.attrs?.text as string,
      marks: [...(node.marks ?? []).filter(({ type }) => type !== "link"), { type: "link", attrs: node.attrs?.link }]
    }
  }
  return node.content ? { ...node, content: node.content.map(fromEditorDocument) } : node
}
