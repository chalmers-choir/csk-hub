import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { type BrowserSession, sessionQuery, sessionScope } from "@/core/auth/session"
import { DESTINATIONS } from "@/core/navigation/destinations"
import { conversationQuery, inboxQuery, likelyConversations } from "@/features/messaging/queries"
import { readOnce } from "./pages"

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

// Only the code, so that a tap on a list entry waits for no more than its data.
const recordPages = [
  "/_app/messages/$conversationId",
  "/_app/news/$postId/",
  "/_app/events/$eventId/",
  "/_app/members/$memberId/"
] as const

const PRELOADS_AT_ONCE = 3

/** Unused data leaves the cache after a while, so the preloads run again in an app that stays open or is returned to. */
const PRELOAD_AGAIN_AFTER_MS = 10 * 60_000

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

/**
 * Loads the main pages and the likeliest Conversations ahead of the first tap, once the first page has rendered: a few
 * at a time, without delaying a navigation. What is still cached is not read again.
 */
export function useWarmNavigation() {
  const router = useRouter()

  useEffect(() => {
    const queryClient = router.options.context.queryClient
    const readSessionScope = () => sessionScope(queryClient.getQueryData<BrowserSession | null>(sessionQuery.queryKey))
    const initialScope = readSessionScope()
    const allPreloads = (): (() => Promise<unknown>)[] => [
      ...entryPages.map((to) => async () => {
        if (router.state.location.pathname !== to) await router.preloadRoute({ to, search: {} })
      }),
      ...recordPages.map((id) => async () => {
        await router.loadRouteChunk(router.routesById[id])
      }),
      async () => {
        const inbox = await queryClient.query({ ...inboxQuery, staleTime: "static" })
        for (const { id } of likelyConversations(inbox)) {
          remainingPreloads.push(() => readOnce(queryClient, conversationQuery(id)))
        }
      }
    ]
    let remainingPreloads = allPreloads()
    let filledAt = Date.now()
    let disposed = false
    let running = 0
    let cancelScheduledWork: (() => void) | undefined

    const canPreload = () =>
      !disposed &&
      initialScope != null &&
      readSessionScope() === initialScope &&
      router.state.status === "idle" &&
      router.state.resolvedLocation !== undefined &&
      connectionAllowsPreloading()

    function startPreloads() {
      cancelScheduledWork = undefined
      while (running < PRELOADS_AT_ONCE && canPreload()) {
        const preload = remainingPreloads.shift()
        if (!preload) return
        running++
        void preload()
          // A speculative failure must not prevent normal navigation or the remaining preloads.
          .catch(() => {})
          .finally(() => {
            running--
            schedulePreloads()
          })
      }
    }

    function schedulePreloads() {
      if (Date.now() - filledAt > PRELOAD_AGAIN_AFTER_MS) {
        remainingPreloads = allPreloads()
        filledAt = Date.now()
      }
      if (cancelScheduledWork || running >= PRELOADS_AT_ONCE || remainingPreloads.length === 0 || !canPreload()) return
      cancelScheduledWork = scheduleIdleWork(startPreloads)
    }

    // Pause while foreground navigation or network conditions prevent preloading.
    const unsubscribe = router.subscribe("onResolved", schedulePreloads)
    document.addEventListener("visibilitychange", schedulePreloads)
    window.addEventListener("online", schedulePreloads)
    schedulePreloads()

    return () => {
      disposed = true
      cancelScheduledWork?.()
      unsubscribe()
      document.removeEventListener("visibilitychange", schedulePreloads)
      window.removeEventListener("online", schedulePreloads)
    }
  }, [router])
}
