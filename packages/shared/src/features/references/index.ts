import { z } from "zod"
import { locales } from "../../core/i18n/locales"
import type { RichTextDocument } from "../rich-text/document"

export const memberId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u)
const page = new RegExp(`^/(?:(${locales.join("|")})/)?(news|events)/([^/]+)$`, "u")

/** Compare the original path too. A browser normalises backslashes, dot segments and credentials. */
export function internalPage(href: string, origin: string) {
  const path = href.startsWith(`${origin}/`) ? href.slice(origin.length) : href
  const match = page.exec(path)
  if (!match || !z.uuid().safeParse(match[3]).success) return null
  return { kind: match[2] === "news" ? ("posts" as const) : ("events" as const), id: match[3].toLowerCase() }
}

const profile = new RegExp(`^/(?:(${locales.join("|")})/)?members/([A-Za-z0-9_-]{1,128})$`, "u")

/** A normal profile link is never a mention. */
export function internalMember(href: string, origin: string) {
  const path = href.startsWith(`${origin}/`) ? href.slice(origin.length) : href
  return profile.exec(path)?.[2] ?? null
}

/** An ordinary link, so that an editor without mentions keeps it. Its text is only @, never a name. */
export function mentionLink(id: string) {
  return `/members/${memberId.parse(id)}#mention`
}

/** What the editor and its static renderer both have on a text node. */
type TextNode = { text?: string; marks?: readonly { type: string; attrs?: Record<string, unknown> }[] }

/** The member a text node mentions. A link with words of its own is an ordinary link, wherever it goes. */
export function mentionedMember({ text, marks }: TextNode) {
  const href: unknown = marks?.find((mark) => mark.type === "link")?.attrs?.href
  // Two mentions of one member side by side share a text node.
  if (typeof href !== "string" || !/^@+$/u.test(text ?? "")) return undefined
  return /^\/members\/([A-Za-z0-9_-]{1,128})#mention$/u.exec(href)?.[1]
}

export function documentMentions(document?: RichTextDocument | null) {
  const ids = new Set<string>()
  function visit(node: RichTextDocument) {
    const id = mentionedMember(node)
    if (id) ids.add(id)
    node.content?.forEach(visit)
  }
  if (document) visit(document)
  return ids
}

/** A mention as a Message stores it. */
export function mentionToken(id: string) {
  return `@[${id}]`
}

// User IDs, including deterministic seeds, are long. Something short in brackets, such as @[todo], is ordinary text.
const messageReference =
  /https?:\/\/[^\s<>"]+|@\[([A-Za-z0-9_-]{16,128})\]|(?<![^\s(])\/(?:[a-z]{2}\/)?(?:members\/[A-Za-z0-9_-]{1,128}|(?:news|events)\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})(?=$|[\s.,!?;:)\]])/giu

/** A Message split into its text, links and mentions. Joining their `text` gives the Message back. */
export function messageParts(text: string) {
  const parts: { text: string; member?: string; href?: string }[] = []
  let start = 0
  for (const match of text.matchAll(messageReference)) {
    if (match.index > start) parts.push({ text: text.slice(start, match.index) })
    if (match[1]) {
      parts.push({ text: match[0], member: match[1] })
      start = match.index + match[0].length
    } else {
      const href = match[0].replace(/[.,!?;:)\]]+$/u, "")
      parts.push(
        href.startsWith("/") && !internalPage(href, "") && !internalMember(href, "")
          ? { text: href }
          : { text: href, href }
      )
      start = match.index + href.length
    }
  }
  if (start < text.length) parts.push({ text: text.slice(start) })
  return parts
}
