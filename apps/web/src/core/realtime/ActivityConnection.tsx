import { renewPresence } from "@csk-hub/api-client"
import { parseApplicationUrl, parseSafeInternalPath } from "@csk-hub/shared/core/navigation/navigation-utils"
import type { ActivityChange, ActivityEvent, Typing } from "@csk-hub/shared/core/realtime/events"
import { resolveActivityToastText } from "@csk-hub/shared/core/realtime/toast-text"
import { type QueryClient, type QueryKey, useQueryClient } from "@tanstack/react-query"
import { useLocation, useNavigate } from "@tanstack/react-router"
import { useEffect, useEffectEvent } from "react"
import { refreshReads } from "@/core/api-client/refresh"
import { useReauthenticate } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { toast } from "@/shared/ui/base/toast"
import { listenToActivity } from "./activity-stream"
import { presenceHeartbeat } from "./presence"
import { canPresentActivity } from "./presentation"
import { forgetOldActivity, inOneTabAtATime, rememberShown, shownActivityKey, wasShown } from "./shown-activity"

/** The cached reads an activity change affects, composed by the app from its features. */
export type AffectedReads = (change: ActivityChange, client: QueryClient) => QueryKey[]

const typingListeners = new Set<(event: Typing) => void>()

export function onTyping(listener: (event: Typing) => void) {
  typingListeners.add(listener)
  return () => {
    typingListeners.delete(listener)
  }
}

const MAX_DEFERRED = 100

const isPageVisible = () => document.visibilityState === "visible"

/**
 * One SSE connection for this session (`GET /api/realtime/events`, frames as the contract's
 * `ActivityStreamFrame`). Each change invalidates the cached reads it affects, so pages on screen
 * refetch and others refresh when next shown; a stream that could not replay what this client
 * missed refreshes every read. Hidden clients never acknowledge notifications.
 */
export function ActivityConnection({ userId, affectedReads }: { userId: string; affectedReads: AffectedReads }) {
  const queryClient = useQueryClient()
  const reauthenticate = useReauthenticate()
  const present = usePresentActivity(userId)

  const invalidate = useEffectEvent((change: ActivityChange) => {
    for (const queryKey of affectedReads(change, queryClient)) void queryClient.invalidateQueries({ queryKey })
  })
  const show = useEffectEvent((event: ActivityEvent, closed: AbortSignal) => void present(event, closed))

  useEffect(() => {
    const closing = new AbortController()
    const { signal } = closing
    const heartbeat = presenceHeartbeat(() => void renewPresence({ signal }))
    const input = () => heartbeat(isPageVisible(), true, Date.now())
    input()
    for (const event of ["keydown", "pointerdown", "scroll", "visibilitychange"]) {
      document.addEventListener(event, input, { signal, passive: true, capture: true })
    }
    const timer = window.setInterval(() => heartbeat(isPageVisible(), false, Date.now()), 15_000)
    const deferred = new Map<string, ActivityEvent>()

    const close = listenToActivity(new EventSource("/api/realtime/events"), {
      typing(event) {
        for (const listener of typingListeners) listener(event)
      },
      activity(event) {
        invalidate(event)
        if (isPageVisible()) show(event, signal)
        else if (event.notify && deferred.size < MAX_DEFERRED) deferred.set(event.id, event)
      },
      reset: () => void refreshReads(queryClient),
      // The account changed status or the session ended: establish who is signed in again.
      unauthorized: () => void reauthenticate()
    })

    // Notifications that arrived while hidden are shown once the page is visible again, if their
    // push deadline has not passed. Reads need no refresh here: the events already invalidated them.
    const resume = () => {
      if (!isPageVisible()) return
      for (const event of deferred.values()) show(event, signal)
      deferred.clear()
    }
    window.addEventListener("online", resume, { signal })
    window.addEventListener("focus", resume, { signal })
    document.addEventListener("visibilitychange", resume, { signal })

    forgetOldActivity(userId)
    return () => {
      window.clearInterval(timer)
      closing.abort()
      close()
    }
  }, [reauthenticate, queryClient, userId])

  return null
}

/** Shows an event as a toast, once across the User's open tabs, and tells the API that it was seen. */
function usePresentActivity(userId: string) {
  const navigate = useNavigate()
  const pathname = useLocation({ select: (location) => location.pathname })
  const readsOlderMessages = useLocation({ select: (location) => "before" in location.search })
  const t = useTranslations("Realtime")

  return async (event: ActivityEvent, closed: AbortSignal) => {
    const canShow = () => !closed.aborted && isPageVisible() && canPresentActivity(event, Date.now())
    const content = event.toast
    if (!content || !canShow()) return

    const href = parseSafeInternalPath(event.href)
    const applicationUrl = parseApplicationUrl(event.href)
    const open = href
      ? () => void navigate({ href })
      : applicationUrl && (() => void window.open(applicationUrl, "_blank", "noopener"))
    // The signed read marker acknowledges only after the refreshed timeline renders.
    if (event.kind === "message.created" && href === pathname && !readsOlderMessages) return

    const key = shownActivityKey(userId, event.id)
    await inOneTabAtATime(key, async () => {
      if (!canShow()) return
      if (!wasShown(key)) {
        toast.add({
          id: event.id,
          title: (
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{resolveActivityToastText(content.title, t)}</span>
          ),
          description: content.description ? (
            <span className="line-clamp-2 [overflow-wrap:anywhere]">{content.description}</span>
          ) : undefined,
          ...(open ? { actionProps: { children: t("open"), onClick: open } } : {})
        })
        rememberShown(key)
      }
      await acknowledge(event.id)
    })
  }
}

async function acknowledge(id: string) {
  await fetch("/api/realtime/ack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    keepalive: true
  }).catch(() => undefined)
}
