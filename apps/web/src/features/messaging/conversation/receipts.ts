import type { Conversation } from "../queries"

export function latestReceipt({ messages, receipts }: Pick<Conversation, "messages" | "receipts">) {
  for (const message of messages.toReversed()) {
    if (!message.isOwnMessage) continue
    const names = receipts
      .filter(
        ({ lastReadSequence, joinedAt }) =>
          lastReadSequence >= message.sequence && (!joinedAt || Date.parse(joinedAt) < message.sentAt.getTime())
      )
      .map((reader) => reader.name)
    if (names.length) return { sequence: message.sequence, names }
  }
}
