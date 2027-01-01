/**
 * Reuses the parts of `previous` that are equal in `next`, so a refresh re-renders only what changed.
 * TanStack Query's own version treats two equal Dates as different, and so replaces every row that holds one.
 */
export function shareUnchanged(previous: unknown, next: unknown): unknown {
  if (previous instanceof Date && next instanceof Date) return previous.getTime() === next.getTime() ? previous : next
  if (Array.isArray(previous) && Array.isArray(next)) return shareArray(previous, next)
  if (isPlainObject(previous) && isPlainObject(next)) return shareObject(previous, next)
  return next
}

function shareArray(previous: unknown[], next: unknown[]) {
  const shared = next.map((item, index) => shareUnchanged(previous[index], item))
  const unchanged = previous.length === next.length && shared.every((item, index) => Object.is(item, previous[index]))
  return unchanged ? previous : shared
}

function shareObject(previous: Record<string, unknown>, next: Record<string, unknown>) {
  const keys = Object.keys(next)
  const shared = Object.fromEntries(keys.map((key) => [key, shareUnchanged(previous[key], next[key])]))
  const sameKeys = keys.length === Object.keys(previous).length && keys.every((key) => Object.hasOwn(previous, key))
  const unchanged = sameKeys && keys.every((key) => Object.is(shared[key], previous[key]))
  return unchanged ? previous : shared
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
}
