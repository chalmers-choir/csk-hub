import { TYPING_INTERVAL_MS, TYPING_LIFETIME_MS, type Typing } from "@csk-hub/shared/core/realtime/events"
import { activityStreamKey, type ConnectActivityBroker } from "./broker"

export function typingStreamKey(userId: string) {
  return `${activityStreamKey(userId)}:typing`
}

export async function publishTyping(
  connect: ConnectActivityBroker,
  userId: string,
  conversationId: string,
  recipients: string[]
) {
  const broker = (await connect()).withCommandOptions({ timeout: 2000 })
  const key = `${typingStreamKey(userId)}:${conversationId}`
  if (!(await broker.set(key, "1", { condition: "NX", expiration: { type: "PX", value: TYPING_INTERVAL_MS } }))) return
  const event: Typing = { userId, conversationId, expiresAt: Date.now() + TYPING_LIFETIME_MS }
  const transaction = broker.multi()
  for (const recipient of recipients) {
    const stream = typingStreamKey(recipient)
    transaction
      .xAdd(stream, "*", { typing: JSON.stringify(event) }, { TRIM: { strategy: "MAXLEN", threshold: 100 } })
      .pExpire(stream, TYPING_LIFETIME_MS)
  }
  await transaction.exec()
}
