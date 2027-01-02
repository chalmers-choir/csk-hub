export const QUICK_REACTIONS = ["🫨", "🌭", "📗", "👅", "🍕", "❤️"] as const

export type Reaction = string

/** A single Unicode emoji, including variation selectors, skin tones, flags and joined sequences. */
export function isReaction(value: string): boolean {
  return /^\p{RGI_Emoji}$/v.test(value)
}

/** Keep the quick choices first, and sort any other emoji consistently. */
export function compareReactions(a: Reaction, b: Reaction): number {
  const rank = (emoji: Reaction) => {
    const index = QUICK_REACTIONS.findIndex((choice) => choice === emoji)
    return index < 0 ? QUICK_REACTIONS.length : index
  }
  return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0)
}
