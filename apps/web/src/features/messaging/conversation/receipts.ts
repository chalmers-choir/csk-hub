import type { Conversation } from "../queries"

type ReceiptWindow = {
  messages: Pick<Conversation["messages"][number], "sequence" | "sentAt" | "isOwnMessage">[]
  receipts: Conversation["receipts"]
}

export function latestReceipt({ messages, receipts }: ReceiptWindow) {
  if (!receipts.length) return
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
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
