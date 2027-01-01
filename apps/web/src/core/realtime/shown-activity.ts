/**
 * Which events this browser has shown the User, so that several open tabs show each one once. Storage can be
 * disabled or full; an event may then be shown in more than one tab.
 */

/** How long the API keeps an event for delivery, after which it can't arrive again. */
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

const userPrefix = (userId: string) => `csk-activity:${userId}:`

export function shownActivityKey(userId: string, eventId: string) {
  return userPrefix(userId) + eventId
}

export async function inOneTabAtATime(key: string, run: () => Promise<void>) {
  if (navigator.locks) await navigator.locks.request(key, run)
  else await run()
}

export function wasShown(key: string) {
  try {
    return localStorage.getItem(key) !== null
  } catch {
    return false
  }
}

export function rememberShown(key: string) {
  try {
    localStorage.setItem(key, String(Date.now()))
  } catch {}
}

export function forgetOldActivity(userId: string) {
  const oldest = Date.now() - RETENTION_MS
  try {
    for (const key of Object.keys(localStorage)) {
      const isOld = key.startsWith(userPrefix(userId)) && Number(localStorage.getItem(key)) < oldest
      if (isOld) localStorage.removeItem(key)
    }
  } catch {}
}
