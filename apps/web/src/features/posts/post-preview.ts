import { mentionedMember } from "@csk-hub/shared/features/references"
import { nodeReference, type ReferenceTarget } from "@/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"

const PREVIEW_LENGTH = 450

type MentionLabel = (memberId: string) => string

function textOf(
  node: RichTextDocument,
  label: MentionLabel,
  pageLabel: (target: ReferenceTarget) => string,
  origin: string
): string {
  if (node.type === "text") {
    const id = mentionedMember(node)
    if (id) return label(id)
    const page = nodeReference(node, origin)
    return page ? pageLabel(page) : (node.text ?? "")
  }
  if (node.type === "hardBreak") return " "
  const separator = node.type === "paragraph" || node.type === "heading" ? "" : " "
  return (node.content ?? []).map((child) => textOf(child, label, pageLabel, origin)).join(separator)
}

/** `label` names a mentioned member. Plain text keeps large headings, lists and tables from dominating the feed. */
export function postPreview(
  document: RichTextDocument,
  label: MentionLabel,
  pageLabel: (target: ReferenceTarget) => string,
  origin = ""
): string {
  const text = textOf(document, label, pageLabel, origin).replace(/\s+/gu, " ").trim()
  const characters = [...text]
  return characters.length > PREVIEW_LENGTH ? `${characters.slice(0, PREVIEW_LENGTH).join("").trimEnd()}…` : text
}
