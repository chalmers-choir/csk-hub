import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { nodeReference, referenceKey, type ReferenceTarget } from "@/features/references"

const PREVIEW_LENGTH = 450

type PreviewPart = string | ReferenceTarget

/** Walk the visible order lazily, with exactly the separators used by the preview. */
function* partsOf(node: RichTextDocument, origin: string): Generator<PreviewPart> {
  if (node.type === "text") {
    yield nodeReference(node, origin) ?? node.text ?? ""
    return
  }
  if (node.type === "hardBreak") {
    yield " "
    return
  }
  const separator = node.type === "paragraph" || node.type === "heading" ? "" : " "
  for (const [index, child] of (node.content ?? []).entries()) {
    if (index) yield separator
    yield* partsOf(child, origin)
  }
}

function normalized(text: string) {
  return text.replace(/\s+/gu, " ").trimStart()
}

/** A reference's visible label is at least one character. Stop at the shortest possible preview prefix. */
export function postPreviewReferences(document: RichTextDocument, origin = ""): ReferenceTarget[] {
  const targets = new Map<string, ReferenceTarget>()
  let prefix = ""
  for (const part of partsOf(document, origin)) {
    if ([...prefix].length >= PREVIEW_LENGTH) break
    if (typeof part === "string") prefix = normalized(prefix + part)
    else {
      targets.set(referenceKey(part), part)
      prefix += "x"
    }
  }
  return [...targets.values()]
}

/** Plain text keeps large headings, lists and tables from dominating the feed. */
export function postPreview(
  document: RichTextDocument,
  label: (memberId: string) => string,
  pageLabel: (target: ReferenceTarget) => string,
  origin = ""
): string {
  const visibleText = (part: PreviewPart) => {
    if (typeof part === "string") return part
    return part.kind === "members" ? label(part.id) : pageLabel(part)
  }
  let text = ""
  for (const part of partsOf(document, origin)) {
    text = normalized(text + visibleText(part))
    if ([...text.trimEnd()].length > PREVIEW_LENGTH) break
  }
  const characters = [...text.trimEnd()]
  return characters.length > PREVIEW_LENGTH
    ? `${characters.slice(0, PREVIEW_LENGTH).join("").trimEnd()}…`
    : characters.join("")
}
