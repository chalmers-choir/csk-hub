import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { type BrowserSession, sessionQuery, sessionScope } from "@/core/auth/session"
import { DESTINATIONS } from "@/core/navigation/destinations"

// Only the entry pages, not every resource they link to. The inbox and feed are likely next stops.
const pages = [
  DESTINATIONS.messages.href,
  DESTINATIONS.news.href,
  DESTINATIONS.events.href,
  DESTINATIONS.home.href,
  DESTINATIONS.account.href,
  DESTINATIONS.members.href,
  "/privacy",
  "/support",
  "/changelog"
] as const

function whenIdle(run: () => void) {
  if (window.requestIdleCallback) {
    const handle = window.requestIdleCallback(run)
    return () => window.cancelIdleCallback(handle)
  }
  // Older Safari has no idle callback.
  const handle = window.setTimeout(run, 250)
  return () => window.clearTimeout(handle)
}

function canWarm() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection
  return (
    document.visibilityState === "visible" &&
    navigator.onLine &&
    !connection?.saveData &&
    connection?.effectiveType !== "slow-2g" &&
    connection?.effectiveType !== "2g"
  )
}

/** Warm the main navigation once per signed-in shell, after the first page renders. Let the router
 * load its own code and data, one destination at a time, without delaying a foreground navigation.
 */
export function useWarmNavigation() {
  const router = useRouter()

  useEffect(() => {
    const client = router.options.context.queryClient
    const currentScope = () => sessionScope(client.getQueryData<BrowserSession | null>(sessionQuery.queryKey))
    const scope = currentScope()
    const remaining = [...pages]
    let stopped = false
    let running = false
    let cancel: (() => void) | undefined
    const ready = () =>
      !stopped &&
      scope != null &&
      currentScope() === scope &&
      router.state.status === "idle" &&
      router.state.resolvedLocation !== undefined &&
      canWarm()

    function schedule() {
      if (cancel || running || remaining.length === 0 || !ready()) return
      cancel = whenIdle(() => {
        cancel = undefined
        if (!ready()) return
        const to = remaining.shift()
        if (to === undefined) return
        if (router.state.location.pathname === to) {
          schedule()
          return
        }
        running = true
        void router
          .preloadRoute({ to, search: {} })
          .catch(() => {})
          .finally(() => {
            running = false
            schedule()
          })
      })
    }

    const unsubscribe = router.subscribe("onResolved", schedule)
    document.addEventListener("visibilitychange", schedule)
    window.addEventListener("online", schedule)
    schedule()
    return () => {
      stopped = true
      cancel?.()
      unsubscribe()
      document.removeEventListener("visibilitychange", schedule)
      window.removeEventListener("online", schedule)
    }
  }, [router])
}
