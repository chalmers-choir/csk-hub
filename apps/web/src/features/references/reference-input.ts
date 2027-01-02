export type ReferenceKind = "members" | "events" | "posts"

export type ReferenceInput = { kind: ReferenceKind; query: string; length: number }

export function referenceInput(beforeCaret: string): ReferenceInput | undefined {
  const match = /(?:^|[\s([{])(@|\/events\/|\/posts\/)((?:(?!\/events\/|\/posts\/)[^\n@]){0,80})$/u.exec(beforeCaret)
  if (!match) return
  const [, trigger, query] = match
  // A pasted link is already a reference, not a request for suggestions.
  if (trigger !== "@" && /^[\da-f]{8}-[\da-f-]{27}$/iu.test(query.trim())) return
  const kind = trigger === "@" ? "members" : trigger === "/events/" ? "events" : "posts"
  return { kind, query, length: trigger.length + query.length }
}

export function referenceHref(kind: "events" | "posts", id: string) {
  return `/${kind === "posts" ? "news" : "events"}/${id}`
}

export function matchesReference(query: string, ...values: string[]) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/u)
  const searchable = values.join(" ").toLocaleLowerCase()
  return words.every((word) => searchable.includes(word))
}
