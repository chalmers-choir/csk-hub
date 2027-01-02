import { TYPING_INTERVAL_MS, TYPING_LIFETIME_MS, typingSchema } from "@csk-hub/shared/core/realtime/events"
import type { z } from "zod"
import { activityStreamKey, type ConnectActivityBroker } from "./broker"

/** What the stream stores. The time left is worked out when a signal is delivered. */
export const typingSignalSchema = typingSchema.omit({ expiresInMs: true })
type TypingSignal = z.infer<typeof typingSignalSchema>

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
  const signal: TypingSignal = { userId, conversationId, expiresAt: Date.now() + TYPING_LIFETIME_MS }
  const transaction = broker.multi()
  for (const recipient of recipients) {
    const stream = typingStreamKey(recipient)
    transaction
      .xAdd(stream, "*", { typing: JSON.stringify(signal) }, { TRIM: { strategy: "MAXLEN", threshold: 100 } })
      .pExpire(stream, TYPING_LIFETIME_MS)
  }
  await transaction.exec()
}
