import { internalPage, messageParts } from "@csk-hub/shared/features/references"
import { referenceKey, shortReferenceTitle, type Candidate } from "@/features/references"

/** Textarea offsets count display characters. Editing inside a name turns it back into ordinary text. */
export function mentionText(
  value: string,
  participants: Candidate[],
  pageTitles: ReadonlyMap<string, string> = new Map(),
  origin = ""
) {
  const mentions: { start: number; end: number; token: string }[] = []
  let display = ""
  for (const part of messageParts(value)) {
    const member = part.member && participants.find(({ id }) => id === part.member)
    const page = part.href && internalPage(part.href, origin)
    const title = page && pageTitles.get(referenceKey(page))
    const label = member ? `@${member.name}` : title ? shortReferenceTitle(title) : null
    if (!label) {
      display += part.text
      continue
    }
    const start = display.length
    display += label
    mentions.push({ start, end: display.length, token: part.text })
  }
  function slice(from: number, to: number) {
    let text = ""
    let position = from
    for (const { start, end, token } of mentions) {
      if (start < from || end > to) continue
      text += display.slice(position, start) + token
      position = end
    }
    return text + display.slice(position, to)
  }
  function edit(next: string) {
    let from = 0
    while (from < display.length && display[from] === next[from]) from++
    let suffix = 0
    while (suffix < Math.min(display.length, next.length) - from && display.at(-suffix - 1) === next.at(-suffix - 1))
      suffix++
    return slice(0, from) + next.slice(from, next.length - suffix) + slice(display.length - suffix, display.length)
  }
  return { display, slice, edit }
}
