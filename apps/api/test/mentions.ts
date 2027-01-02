import { mentionLink } from "@csk-hub/shared/features/references"

/** A document that holds nothing but mentions of these Users. */
export function mentioning(...userIds: string[]) {
  const mentions = userIds.map((id) => ({
    type: "text",
    text: "@",
    marks: [{ type: "link", attrs: { href: mentionLink(id) } }]
  }))
  return { type: "doc", content: [{ type: "paragraph", content: mentions }] }
}
