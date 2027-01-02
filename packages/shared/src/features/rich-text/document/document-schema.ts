import { type Extensions, getSchema, type JSONContent } from "@tiptap/core"
import { Node as ProseMirrorNode, type Schema } from "@tiptap/pm/model"
import { baseFeatures, type HeadingLevel } from "./features"
import { MAX_INLINE_PHOTOS, photoIds, photoUrl } from "../photo"
import { safeLinkHref } from "./safe-link-href"

export type RichTextDocument = JSONContent

/**
 * What a consumer says a document may contain, and everything the module derives from
 * that: the extensions to build an editor from, and the normaliser that turns whatever a
 * browser submitted into a document this schema would itself have produced.
 */
export type DocumentSchema = {
  extensions: Extensions
  /** The heading levels allowed, in ascending order; empty when headings are not. */
  headingLevels: readonly HeadingLevel[]
  /** The node and mark types a document may contain, by name. */
  nodeTypes: ReadonlySet<string>
  markTypes: ReadonlySet<string>
  /** A stored document from an untrusted value, or null when there is no document in it. */
  normalize: (value: unknown) => RichTextDocument | null
  /** From the JSON string a form submits. */
  parse: (json: string) => RichTextDocument | null
}

type UnknownRecord = Record<string, unknown>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isHeadingLevel(value: unknown): value is HeadingLevel {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 6
}

function configuredHeadingLevels(extensions: Extensions): HeadingLevel[] {
  const heading = extensions.find((extension) => extension.name === "heading")
  const levels = (heading?.options as { levels?: unknown } | undefined)?.levels
  if (!Array.isArray(levels)) return []
  return levels.filter(isHeadingLevel).sort((a, b) => a - b)
}

function nearestLevel(levels: readonly HeadingLevel[], requested: unknown): HeadingLevel {
  const wanted = Number(requested)
  if (!Number.isFinite(wanted)) return levels[0] ?? 1
  return levels.reduce((best, level) => (Math.abs(level - wanted) < Math.abs(best - wanted) ? level : best))
}

/** Null is the default Tiptap writes itself. */
function cellAlignment(requested: unknown): string | null {
  return requested === "left" || requested === "center" || requested === "right" ? requested : null
}

function orderedListStart(requested: unknown): number {
  return Number.isSafeInteger(requested) && (requested as number) > 0 ? (requested as number) : 1
}

function createNormalizer(schema: Schema, headingLevels: readonly HeadingLevel[]) {
  /**
   * Attribute values the schema cannot police on its own. A type absent here keeps
   * whatever attributes it declares.
   */
  const attributeRules: Record<string, (attrs: UnknownRecord) => UnknownRecord> = {
    photo: (attrs) => ({ fileId: attrs.fileId, alt: typeof attrs.alt === "string" ? attrs.alt.slice(0, 200) : "" }),
    heading: (attrs) => ({ ...attrs, level: nearestLevel(headingLevels, attrs.level) }),
    orderedList: (attrs) => ({ ...attrs, start: orderedListStart(attrs.start) }),
    tableHeader: (attrs) => ("align" in attrs ? { ...attrs, align: cellAlignment(attrs.align) } : attrs),
    tableCell: (attrs) => ("align" in attrs ? { ...attrs, align: cellAlignment(attrs.align) } : attrs)
  }

  function pruneAttrs(type: string, declared: object | null | undefined, attrs: unknown): UnknownRecord | undefined {
    if (!declared) return undefined

    const source = isRecord(attrs) ? attrs : {}
    const kept: UnknownRecord = {}
    for (const name of Object.keys(declared)) {
      if (name in source) kept[name] = source[name]
    }

    const ruled = attributeRules[type]?.(kept) ?? kept
    return Object.keys(ruled).length > 0 ? ruled : undefined
  }

  function pruneMarks(marks: unknown): JSONContent["marks"] {
    if (!Array.isArray(marks)) return undefined

    const kept = marks.flatMap((mark) => {
      if (!isRecord(mark) || typeof mark.type !== "string") return []

      const markType = schema.marks[mark.type]
      if (!markType) return []

      const attrs = pruneAttrs(mark.type, markType.spec.attrs, mark.attrs)
      // A link with nowhere safe to point is not a link; the words it wrapped survive.
      if (mark.type === "link" && !safeLinkHref(attrs?.href)) return []

      return [attrs ? { type: mark.type, attrs } : { type: mark.type }]
    })

    return kept.length > 0 ? kept : undefined
  }

  /**
   * Zero or more nodes, because a node the schema does not know is replaced by its own
   * children: a pasted wrapper loses its markup without taking the words with it.
   */
  function pruneNode(value: unknown): JSONContent[] {
    if (!isRecord(value) || typeof value.type !== "string") return []

    const type = value.type
    const children = pruneContent(value.content)

    if (type === "text") {
      if (typeof value.text !== "string" || value.text === "") return []
      const marks = pruneMarks(value.marks)
      return [marks ? { type, text: value.text, marks } : { type, text: value.text }]
    }

    const nodeType = schema.nodes[type]
    if (!nodeType) return children

    const node: JSONContent = { type }
    const attrs = pruneAttrs(type, nodeType.spec.attrs, value.attrs)
    if (type === "photo" && !photoUrl(attrs?.fileId)) return []
    if (attrs) node.attrs = attrs
    if (children.length > 0) node.content = children

    return [node]
  }

  function pruneContent(content: unknown): JSONContent[] {
    return Array.isArray(content) ? content.flatMap(pruneNode) : []
  }

  return function normalize(value: unknown): RichTextDocument | null {
    if (!isRecord(value)) return null

    const content = pruneContent(value.content)
    if (content.length === 0) return null

    try {
      const document = ProseMirrorNode.fromJSON(schema, { type: "doc", content })
      // `fromJSON` builds whatever it is handed; `check` is what rejects a shape the
      // schema forbids, such as a list item loose in the body. The editor cannot make
      // one, so a document that fails here came from somewhere else and is refused
      // rather than repaired.
      document.check()

      // A document is words. Nothing but an empty paragraph, or a lone divider, is the
      // empty submission a form is meant to reject.
      const json = document.toJSON() as RichTextDocument
      const photos = photoIds(json)
      return photos.length > MAX_INLINE_PHOTOS || (document.textContent.trim() === "" && !photos.length) ? null : json
    } catch {
      return null
    }
  }
}

/**
 * The schema for one kind of document, from the features its consumer allows. Building
 * one walks every extension, so a consumer creates it once at module level.
 */
export function createDocumentSchema(features: readonly Extensions[]): DocumentSchema {
  const extensions = [...baseFeatures, ...features.flat()]
  const headingLevels = configuredHeadingLevels(extensions)
  const schema = getSchema(extensions)
  const normalize = createNormalizer(schema, headingLevels)

  return {
    extensions,
    headingLevels,
    nodeTypes: new Set(Object.keys(schema.nodes)),
    markTypes: new Set(Object.keys(schema.marks)),
    normalize,
    parse: (json) => {
      try {
        return normalize(JSON.parse(json))
      } catch {
        return null
      }
    }
  }
}
