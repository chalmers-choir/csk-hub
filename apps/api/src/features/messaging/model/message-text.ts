import { decrypt, encrypt } from "@/core/encryption"

/** What identifies a Message's place for good. Its text can be decrypted only there. */
type MessagePosition = { conversationId: string; sequence: number }

function boundTo({ conversationId, sequence }: MessagePosition) {
  return `message:${conversationId}:${sequence}`
}

/** `message.text` as the database holds it. */
export function encryptMessageText(position: MessagePosition, text: string) {
  return encrypt(text, boundTo(position))
}

export function decryptMessageText(position: MessagePosition, stored: string) {
  return decrypt(stored, boundTo(position))
}
