import { compareReactions, type Reaction } from "@csk-hub/shared/shared/reactions"

type ReactionCount = { emoji: Reaction; count: number; mine: boolean }

/** The reactions as they will be once the reader's choice is saved; null removes their reaction. */
export function optimisticReaction(reactions: ReactionCount[], choice: Reaction | null): ReactionCount[] {
  const byEmoji = new Map(reactions.map((reaction) => [reaction.emoji, reaction]))
  if (choice !== null && !byEmoji.has(choice)) byEmoji.set(choice, { emoji: choice, count: 0, mine: false })
  return [...byEmoji.values()]
    .flatMap(({ emoji, count, mine: wasMine }) => {
      const mine = choice === emoji
      const nextCount = count - Number(wasMine) + Number(mine)
      return nextCount > 0 ? [{ emoji, count: nextCount, mine }] : []
    })
    .sort((a, b) => compareReactions(a.emoji, b.emoji))
}

/** Reconcile only the requested emoji, leaving all other reactions untouched. */
export function optimisticPostReactions(
  reactions: ReactionCount[],
  pending: { emoji: Reaction; active: boolean }[]
): ReactionCount[] {
  const byEmoji = new Map(reactions.map((reaction) => [reaction.emoji, reaction]))
  for (const { emoji, active } of pending) {
    const previous = byEmoji.get(emoji) ?? { emoji, mine: false, count: 0 }
    const count = previous.count - Number(previous.mine) + Number(active)
    if (count > 0) byEmoji.set(emoji, { emoji, count, mine: active })
    else byEmoji.delete(emoji)
  }
  return [...byEmoji.values()].sort((a, b) => compareReactions(a.emoji, b.emoji))
}
