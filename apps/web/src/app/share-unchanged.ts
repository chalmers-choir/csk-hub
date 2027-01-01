function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/**
 * `next` with every part that equals `previous` replaced by it, so a refresh re-renders only what changed.
 * TanStack Query's own sharing treats two equal Dates as different, and so replaces every row that holds one.
 */
export function shareUnchanged(previous: unknown, next: unknown): unknown {
  if (Object.is(previous, next)) return previous
  if (previous instanceof Date && next instanceof Date) return previous.getTime() === next.getTime() ? previous : next
  if (Array.isArray(previous) && Array.isArray(next)) {
    const shared = next.map((item, index) => shareUnchanged(previous[index], item))
    return previous.length === next.length && shared.every((item, index) => item === previous[index])
      ? previous
      : shared
  }
  if (isPlainObject(previous) && isPlainObject(next)) {
    const keys = Object.keys(next)
    const shared = Object.fromEntries(keys.map((key) => [key, shareUnchanged(previous[key], next[key])]))
    const unchanged = keys.every((key) => Object.hasOwn(previous, key) && shared[key] === previous[key])
    return unchanged && Object.keys(previous).length === keys.length ? previous : shared
  }
  return next
}
