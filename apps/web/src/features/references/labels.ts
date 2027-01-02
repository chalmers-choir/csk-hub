import { internalPage, mentionedMember, type messageParts } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { ReferenceKind } from "./reference-input"

export type ReferenceTarget = { kind: ReferenceKind; id: string }

export function referenceKey({ kind, id }: ReferenceTarget) {
  return `${kind}:${id}`
}

/** Keep deliberately authored link labels; only replace a member token or a raw internal URL. */
export function nodeReference(node: Parameters<typeof mentionedMember>[0], origin: string): ReferenceTarget | null {
  const member = mentionedMember(node)
  if (member) return { kind: "members", id: member }
  const href = node.marks?.find(({ type }) => type === "link")?.attrs?.href
  return typeof href === "string" && node.text === href ? internalPage(href, origin) : null
}

export function documentReferences(
  document: RichTextDocument | null | undefined,
  origin: string,
  includeCards = false
) {
  const found = new Map<string, ReferenceTarget>()
  function visit(node: RichTextDocument) {
    const target = nodeReference(node, origin)
    if (target) found.set(referenceKey(target), target)
    // The detail renderer expands a standalone internal link into a card, even with an authored label.
    if (includeCards && node.type === "paragraph") {
      const written = node.content?.filter(({ type, text }) => type !== "text" || text?.trim()) ?? []
      const href = written.length === 1 ? written[0].marks?.find(({ type }) => type === "link")?.attrs?.href : null
      const card = typeof href === "string" ? internalPage(href, origin) : null
      if (card) found.set(referenceKey(card), card)
    }
    node.content?.forEach(visit)
  }
  if (document) visit(document)
  return [...found.values()]
}

/** A preview only resolves member mentions and internal Post/Event links, never ordinary URLs. */
export function messageReferenceTarget(
  part: ReturnType<typeof messageParts>[number],
  origin: string
): ReferenceTarget | null {
  if (part.member) return { kind: "members", id: part.member }
  return part.href ? internalPage(part.href, origin) : null
}

export function messageReferences(parts: ReturnType<typeof messageParts>, origin: string) {
  const found = new Map<string, ReferenceTarget>()
  for (const part of parts) {
    const target = messageReferenceTarget(part, origin)
    if (target) found.set(referenceKey(target), target)
  }
  return [...found.values()]
}

export function shortReferenceTitle(title: string) {
  const characters = [...title]
  return characters.length <= 64 ? title : `${characters.slice(0, 63).join("").trimEnd()}…`
}
