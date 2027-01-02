import type { Conversation } from "../queries"

type ReceiptWindow = {
  messages: Pick<Conversation["messages"][number], "sequence" | "sentAt">[]
  receipts: Conversation["receipts"]
}

/** Each reader appears exactly once, at their last read message, provided it is loaded and was sent after joining. */
export function receiptPositions({ messages, receipts }: ReceiptWindow) {
  const bySequence = new Map(messages.map((message) => [message.sequence, message]))
  const positions = new Map<number, Conversation["receipts"]>()
  for (const receipt of receipts) {
    const at = bySequence.get(receipt.lastReadSequence)
    if (!at || (receipt.joinedAt && Date.parse(receipt.joinedAt) >= at.sentAt.getTime())) continue
    const readers = positions.get(at.sequence) ?? []
    readers.push(receipt)
    positions.set(at.sequence, readers)
  }
  return positions
}
