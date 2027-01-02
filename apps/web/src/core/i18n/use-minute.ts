import { useSyncExternalStore } from "react"

export const MINUTE = 60_000

const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function notify() {
  if (document.visibilityState !== "visible") return
  for (const listener of listeners) listener()
}

/** One timer for every time on the page. It stops when none is shown. */
function subscribe(listener: () => void) {
  if (!listeners.size) {
    timer = setInterval(notify, MINUTE)
    document.addEventListener("visibilitychange", notify)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    clearInterval(timer)
    document.removeEventListener("visibilitychange", notify)
  }
}

const currentMinute = () => Math.floor(Date.now() / MINUTE)

/** The current minute since the epoch. Rerenders as it passes, and when the page is shown again. */
export function useMinute() {
  return useSyncExternalStore(subscribe, currentMinute, currentMinute)
}
