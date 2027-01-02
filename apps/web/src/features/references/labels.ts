import { internalPage, mentionedMember } from "@csk-hub/shared/features/references"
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

export function documentReferences(document: RichTextDocument | null | undefined, origin: string) {
  const found = new Map<string, ReferenceTarget>()
  function visit(node: RichTextDocument) {
    const target = nodeReference(node, origin)
    if (target) found.set(referenceKey(target), target)
    node.content?.forEach(visit)
  }
  if (document) visit(document)
  return [...found.values()]
}

export function shortReferenceTitle(title: string) {
  const characters = [...title]
  return characters.length <= 64 ? title : `${characters.slice(0, 63).join("").trimEnd()}…`
}
