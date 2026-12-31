import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"

const PREVIEW_LENGTH = 450

function textOf(node: RichTextDocument): string {
  if (node.type === "text") return node.text ?? ""
  if (node.type === "hardBreak") return " "
  const separator = node.type === "paragraph" || node.type === "heading" ? "" : " "
  return (node.content ?? []).map(textOf).join(separator)
}

/** Plain text keeps large headings, lists and tables from dominating the feed. */
export function postPreview(document: RichTextDocument): string {
  const text = textOf(document).replace(/\s+/gu, " ").trim()
  const characters = [...text]
  return characters.length > PREVIEW_LENGTH ? `${characters.slice(0, PREVIEW_LENGTH).join("").trimEnd()}…` : text
}
