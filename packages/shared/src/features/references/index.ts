import { z } from "zod"
import { locales } from "../../core/i18n/locales"
import type { RichTextDocument } from "../rich-text/document"

export const memberId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u)
const page = new RegExp(`^/(?:(${locales.join("|")})/)?(news|events)/([^/]+)$`, "u")

/** Compare the original path too. A browser normalises backslashes, dot segments and credentials. */
export function internalPage(href: string, origin: string) {
  const path = href.startsWith(origin + "/") ? href.slice(origin.length) : href
  const match = page.exec(path)
  if (!match || !z.uuid().safeParse(match[3]).success) return null
  return { kind: match[2] === "news" ? ("posts" as const) : ("events" as const), id: match[3].toLowerCase() }
}

/** An ordinary link so even editors without a picker retain it. Only the @ is stored as text. */
export function mentionLink(id: string) {
  return `/members/${memberId.parse(id)}#mention`
}

export function mentionedMember(href: unknown) {
  return typeof href === "string" ? /^\/members\/([A-Za-z0-9_-]{1,128})#mention$/u.exec(href)?.[1] : undefined
}

export function documentMentions(document?: RichTextDocument | null) {
  const ids = new Set<string>()
  function visit(node: RichTextDocument) {
    if (node.type === "text") {
      for (const mark of node.marks ?? []) {
        const id = mark.type === "link" && mentionedMember(mark.attrs?.href)
        if (id) ids.add(id)
      }
    }
    node.content?.forEach(visit)
  }
  if (document) visit(document)
  return ids
}

export function messageParts(text: string) {
  const parts: { text: string; member?: string; href?: string }[] = []
  let start = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"]+|@\[([A-Za-z0-9_-]{1,128})\]/giu)) {
    if (match.index > start) parts.push({ text: text.slice(start, match.index) })
    if (match[1]) {
      parts.push({ text: match[0], member: match[1] })
      start = match.index + match[0].length
    } else {
      const href = match[0].replace(/[.,!?;:)\]]+$/u, "")
      parts.push({ text: href, href })
      start = match.index + href.length
    }
  }
  if (start < text.length) parts.push({ text: text.slice(start) })
  return parts
}
