import { MemberMention, Reference, PageReferenceLabel, nodeReference } from "@/features/references"
import { internalMember, internalPage, mentionedMember, messageParts } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { photoUrl } from "@csk-hub/shared/features/rich-text/document/photo"
import { safeLinkHref } from "@csk-hub/shared/features/rich-text/document/safe-link-href"
import {
  type JSONMarkType,
  type JSONNodeType,
  renderJSONContentToReactElement,
  type TiptapStaticRendererOptions
} from "@tiptap/static-renderer/json/react"
import { createElement, Fragment, type ReactNode } from "react"
import { RichTextProse } from "../prose"

// Spelled out rather than read off `renderJSONContentToReactElement`: that function's
// node and mark types are generic, so `Parameters<…>` yields their bare constraints
// instead of the JSON shapes the mappings are actually handed.
type RenderOptions = TiptapStaticRendererOptions<ReactNode, JSONMarkType, JSONNodeType>

/** A stored row may hold anything, so spans are coerced to positive whole numbers. */
function cellSpan(value: unknown): number {
  const span = Number(value)
  return Number.isInteger(span) && span > 0 ? span : 1
}

const CELL_ALIGNMENTS = new Set(["left", "center", "right"])

function cellAttributes(attrs: JSONNodeType["attrs"]): {
  colSpan?: number
  rowSpan?: number
  style?: { textAlign: "left" | "center" | "right" }
} {
  const colSpan = cellSpan(attrs?.colspan)
  const rowSpan = cellSpan(attrs?.rowspan)
  const align = attrs?.align

  return {
    colSpan: colSpan > 1 ? colSpan : undefined,
    rowSpan: rowSpan > 1 ? rowSpan : undefined,
    style: CELL_ALIGNMENTS.has(align) ? { textAlign: align } : undefined
  }
}

/**
 * The columns of a table, the way the editor's own table view lays them out: one `<col>`
 * per column a cell covers — so a merged cell counts for all of them — carrying the
 * stored width where the author has dragged a column.
 */
function tableColumns(table: JSONNodeType): (number | undefined)[] {
  const columns: (number | undefined)[] = []

  for (const cell of table.content?.[0]?.content ?? []) {
    const stored = cell.attrs?.colwidth
    for (let index = 0; index < cellSpan(cell.attrs?.colspan); index += 1) {
      const width = Array.isArray(stored) ? Number(stored[index]) : Number.NaN
      columns.push(Number.isFinite(width) && width > 0 ? width : undefined)
    }
  }

  return columns
}

/** A stored level may be outside h1–h6. */
function headingTag(level: unknown): string {
  const parsed = Number(level)
  return `h${Number.isInteger(parsed) ? Math.min(Math.max(parsed, 1), 6) : 1}`
}

/** The link to a Post or an Event that is all a paragraph holds, apart from space typed around it. */
function linkAlone(paragraph: JSONNodeType) {
  const written = (paragraph.content ?? []).filter(({ type, text }) => type !== "text" || text?.trim())
  if (written.length !== 1) return null
  const [{ text, marks }] = written
  const href: unknown = marks?.find((mark) => mark.type === "link")?.attrs?.href
  if (typeof href !== "string" || !internalPage(href, globalThis.location?.origin ?? "")) return null
  return { href, text }
}

/**
 * How each node the module supports is drawn. The mapping is an allowlist, not a
 * fallback: a node with no entry keeps its words and loses its markup, and nothing is
 * handed to `dangerouslySetInnerHTML`, so text that looks like markup stays text.
 */
const nodeMapping = {
  doc: ({ children }) => <Fragment>{children}</Fragment>,
  paragraph: ({ node, children }) => {
    const link = linkAlone(node)
    if (!link) return <p>{children}</p>
    return (
      <p>
        <Reference href={link.href} card>
          {link.text}
        </Reference>
      </p>
    )
  },
  text: ({ node }) => {
    if (node.marks?.some((mark) => mark.type === "link")) return node.text ?? null
    return messageParts(node.text ?? "").map((part, index) =>
      part.href && internalMember(part.href, globalThis.location?.origin ?? "") ? (
        <Reference key={index} href={part.href}>
          {part.text}
        </Reference>
      ) : (
        part.text
      )
    )
  },
  heading: ({ node, children }) => createElement(headingTag(node.attrs?.level), null, children),
  bulletList: ({ children }) => <ul>{children}</ul>,
  orderedList: ({ node, children }) => {
    const start = node.attrs?.start
    return <ol start={Number.isSafeInteger(start) && start > 1 ? start : undefined}>{children}</ol>
  },
  listItem: ({ children }) => <li>{children}</li>,
  blockquote: ({ children }) => <blockquote>{children}</blockquote>,
  horizontalRule: () => <hr />,
  photo: ({ node }) => {
    const src = photoUrl(node.attrs?.fileId)
    return src ? <img src={src} alt={typeof node.attrs?.alt === "string" ? node.attrs.alt : ""} loading="lazy" /> : null
  },
  // The colgroup matches the editor's, which lays the columns out differently without it.
  table: ({ node, children }) => (
    <div className="rich-text-table-scroll">
      <table>
        <colgroup>
          {tableColumns(node).map((width, column) => (
            <col key={column} style={width === undefined ? undefined : { width: `${width}px` }} />
          ))}
        </colgroup>
        <tbody>{children}</tbody>
      </table>
    </div>
  ),
  tableRow: ({ children }) => <tr>{children}</tr>,
  tableHeader: ({ node, children }) => (
    <th scope="col" {...cellAttributes(node.attrs)}>
      {children}
    </th>
  ),
  tableCell: ({ node, children }) => <td {...cellAttributes(node.attrs)}>{children}</td>
} satisfies RenderOptions["nodeMapping"]

/** How each mark the module supports is drawn, on the same allowlist terms as the nodes. */
const markMapping = {
  bold: ({ children }) => <strong>{children}</strong>,
  italic: ({ children }) => <em>{children}</em>,
  link: ({ mark, node, children }) => {
    const member = mentionedMember(node)
    if (member) return <MemberMention id={member} />
    const href = safeLinkHref(mark.attrs?.href)
    // Drop the unsafe destination, keep the words it was wrapped around.
    if (!href) return <Fragment>{children}</Fragment>
    return (
      <Reference href={href} showTitle={!!nodeReference(node, globalThis.location?.origin ?? "")}>
        {children}
      </Reference>
    )
  }
} satisfies RenderOptions["markMapping"]

// Unknown nodes and marks lose their markup but keep their words: better unstyled than
// swallowed.
const unhandled = { unhandledNode: ({ children }) => <Fragment>{children}</Fragment> } satisfies Pick<
  RenderOptions,
  "unhandledNode"
>

const renderDocument = renderJSONContentToReactElement({
  nodeMapping,
  markMapping,
  ...unhandled,
  unhandledMark: ({ children }) => <Fragment>{children}</Fragment>
})

/**
 * The same document with its links reduced to the words they wrapped. A card that is
 * itself a link to the Post cannot hold an `<a>`: the parser closes the outer anchor
 * rather than nesting it, leaving markup neither renderer wrote.
 */
const renderDocumentWithoutLinks = renderJSONContentToReactElement({
  nodeMapping: {
    ...nodeMapping,
    text: ({ node }) => node.text ?? null,
    paragraph: ({ children }) => <p>{children}</p>
  },
  markMapping: {
    ...markMapping,
    link: ({ node, children }) => {
      const member = mentionedMember(node)
      if (member) return <MemberMention id={member} plain />
      const page = nodeReference(node, globalThis.location?.origin ?? "")
      return page && page.kind !== "members" ? (
        <PageReferenceLabel page={{ kind: page.kind, id: page.id }} />
      ) : (
        <Fragment>{children}</Fragment>
      )
    }
  },
  ...unhandled,
  unhandledMark: ({ children }) => <Fragment>{children}</Fragment>
})

type ReadingOptions = {
  /** Draw links as plain words. For a surface that is itself a link, and nothing else. */
  linksAsText?: boolean
}

export function renderRichText(document: RichTextDocument, { linksAsText }: ReadingOptions = {}): ReactNode {
  return linksAsText ? renderDocumentWithoutLinks({ content: document }) : renderDocument({ content: document })
}

/** Drawn by Tiptap's static renderer, so no part of the editor reaches a reader. */
export function RichTextContent({
  document,
  className,
  linksAsText
}: { document: RichTextDocument; className?: string } & ReadingOptions) {
  return <RichTextProse className={className}>{renderRichText(document, { linksAsText })}</RichTextProse>
}
