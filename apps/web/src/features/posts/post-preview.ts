import { mentionedMember } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"

const PREVIEW_LENGTH = 450

type MentionLabel = (memberId: string) => string

function textOf(node: RichTextDocument, label: MentionLabel): string {
  if (node.type === "text") {
    const id = mentionedMember(node)
    return id ? label(id) : (node.text ?? "")
  }
  if (node.type === "hardBreak") return " "
  const separator = node.type === "paragraph" || node.type === "heading" ? "" : " "
  return (node.content ?? []).map((child) => textOf(child, label)).join(separator)
}

/** `label` names a mentioned member. Plain text keeps large headings, lists and tables from dominating the feed. */
export function postPreview(document: RichTextDocument, label: MentionLabel): string {
  const text = textOf(document, label).replace(/\s+/gu, " ").trim()
  const characters = [...text]
  return characters.length > PREVIEW_LENGTH ? `${characters.slice(0, PREVIEW_LENGTH).join("").trimEnd()}…` : text
}
