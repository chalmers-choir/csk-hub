import { REACTIONS, type Reaction } from "@csk-hub/shared/shared/reactions"

type ReactionCount = { emoji: Reaction; count: number; mine: boolean }

/** The reactions as they will be once the reader's choice is saved; null removes their reaction. */
export function optimisticReaction(reactions: ReactionCount[], choice: Reaction | null): ReactionCount[] {
  return REACTIONS.flatMap((emoji) => {
    const saved = reactions.find((reaction) => reaction.emoji === emoji)
    const mine = choice === emoji
    const count = (saved?.count ?? 0) - Number(saved?.mine ?? false) + Number(mine)
    return count > 0 ? [{ emoji, count, mine }] : []
  })
}
