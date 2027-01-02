/** Identifies one Message a member means to send, however many attempts that takes. */
export function createMessageIdempotencyKey(): string {
  return crypto.randomUUID()
}
