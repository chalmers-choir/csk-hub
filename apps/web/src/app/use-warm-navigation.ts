import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { type BrowserSession, sessionQuery, sessionScope } from "@/core/auth/session"
import { DESTINATIONS } from "@/core/navigation/destinations"

// Only the entry pages, not every resource they link to. The inbox and feed are likely next stops.
const entryPages = [
  DESTINATIONS.messages.href,
  DESTINATIONS.news.href,
  DESTINATIONS.events.href,
  DESTINATIONS.home.href,
  DESTINATIONS.account.href,
  "/me/settings",
  DESTINATIONS.members.href,
  "/privacy",
  "/support",
  "/changelog"
] as const

function scheduleIdleWork(run: () => void) {
  if (window.requestIdleCallback) {
    const handle = window.requestIdleCallback(run)
    return () => window.cancelIdleCallback(handle)
  }
  // Older Safari has no idle callback.
  const handle = window.setTimeout(run, 250)
  return () => window.clearTimeout(handle)
}

function connectionAllowsPreloading() {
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
    const queryClient = router.options.context.queryClient
    const readSessionScope = () => sessionScope(queryClient.getQueryData<BrowserSession | null>(sessionQuery.queryKey))
    const initialScope = readSessionScope()
    const remainingPages = [...entryPages]
    let disposed = false
    let preloading = false
    let cancelScheduledWork: (() => void) | undefined

    const canPreload = () =>
      !disposed &&
      initialScope != null &&
      readSessionScope() === initialScope &&
      router.state.status === "idle" &&
      router.state.resolvedLocation !== undefined &&
      connectionAllowsPreloading()

    function preloadNextPage() {
      cancelScheduledWork = undefined
      if (!canPreload()) return

      const to = remainingPages.shift()
      if (to === undefined) return
      if (router.state.location.pathname === to) {
        scheduleNextPage()
        return
      }

      preloading = true
      void router
        .preloadRoute({ to, search: {} })
        // A speculative failure must not prevent normal navigation or the remaining preloads.
        .catch(() => {})
        .finally(() => {
          preloading = false
          scheduleNextPage()
        })
    }

    function scheduleNextPage() {
      if (cancelScheduledWork || preloading || remainingPages.length === 0 || !canPreload()) return
      cancelScheduledWork = scheduleIdleWork(preloadNextPage)
    }

    // Pause while foreground navigation or network conditions prevent preloading.
    const unsubscribe = router.subscribe("onResolved", scheduleNextPage)
    document.addEventListener("visibilitychange", scheduleNextPage)
    window.addEventListener("online", scheduleNextPage)
    scheduleNextPage()

    return () => {
      disposed = true
      cancelScheduledWork?.()
      unsubscribe()
      document.removeEventListener("visibilitychange", scheduleNextPage)
      window.removeEventListener("online", scheduleNextPage)
    }
  }, [router])
}
