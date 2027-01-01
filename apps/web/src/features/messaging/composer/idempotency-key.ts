/** A composer retains this until a send succeeds. */
export function createMessageIdempotencyKey(): string {
  return crypto.randomUUID()
}

export function nextMessageIdempotencyKey(previousKey: string, createKey = createMessageIdempotencyKey) {
  let nextKey = createKey()
  while (nextKey === previousKey) nextKey = createKey()
  return nextKey
}
