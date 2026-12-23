/** The single active-recipient rule used by direct-message reads and writes. */
export function canReceiveDirectMessages({ exists, banned }: { exists: boolean; banned: boolean }) {
  return exists && !banned
}

/** Null is an erased counterpart; undefined means the caller is outside the pair. */
export function getDirectCounterpartId(
  pair: { firstMemberId: string | null; secondMemberId: string | null },
  userId: string
) {
  if (pair.firstMemberId === userId) return pair.secondMemberId
  if (pair.secondMemberId === userId) return pair.firstMemberId
  return undefined
}
