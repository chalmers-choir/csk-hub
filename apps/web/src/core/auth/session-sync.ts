import type { Client } from "@csk-hub/api-client/client"
import type { QueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { isUnauthenticated } from "@/core/api-client/result"
import { reloadSession, sessionQuery, sessionScope } from "./session"

/** What the app does when the signed-in identity may have changed. The router context carries it. */
export type SessionSync = {
  /** After a 401 or an account-status event: reloads the session and re-checks the current page's access. */
  reauthenticate: () => Promise<void>
  /** After signing in or out: tells the other open tabs to reload their session, then reloads this tab's. */
  sessionChanged: () => Promise<void>
  /** Stops listening, for hot reloads and tests. */
  disconnect: () => void
}

/**
 * Keeps this tab in step with the signed-in identity:
 * - a read on screen answering 401 (seen by the query cache) or a command answering 401 (any
 *   request but a GET, seen by the API client) reloads the session and re-checks the page; a 401
 *   from a read nobody watches is left to the page loader;
 * - a reloaded session for a different identity or role drops every other cached read and write,
 *   such as an unsent Message, and re-checks the page;
 * - signing in or out in another tab reloads the session here.
 */
export function connectSessionSync({
  queryClient,
  router,
  apiClient
}: {
  queryClient: QueryClient
  router: { invalidate: () => Promise<unknown> }
  apiClient: Client
}): SessionSync {
  let recovery: Promise<void> | undefined
  function reauthenticate() {
    recovery ??= recover().finally(() => {
      recovery = undefined
    })
    return recovery
  }
  async function recover() {
    const previous = sessionScope(queryClient.getQueryData(sessionQuery.queryKey))
    const session = await reloadSession(queryClient)
    // A changed scope already re-checks the page when the session query succeeds.
    if (previous === sessionScope(session)) await router.invalidate()
  }
  function onUnauthenticated() {
    void reauthenticate().catch(() => {})
  }

  let scope = sessionScope(queryClient.getQueryData(sessionQuery.queryKey))
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return
    const { action, query } = event
    if (action.type === "error" && isUnauthenticated(action.error) && query.getObserversCount() > 0) onUnauthenticated()
    if (action.type !== "success" || action.manual || query.queryKey[0] !== sessionQuery.queryKey[0]) return
    const previous = scope
    scope = sessionScope(queryClient.getQueryData(sessionQuery.queryKey))
    if (previous !== undefined && previous !== scope) {
      queryClient.removeQueries({ predicate: (read) => read !== query })
      queryClient.getMutationCache().clear()
      void router.invalidate()
    }
  })

  const unauthenticatedCommands = apiClient.interceptors.response.use((response, request) => {
    if (response.status === 401 && request.method !== "GET") onUnauthenticated()
    return response
  })

  const otherTabs = new BroadcastChannel("csk-hub:session-change")
  otherTabs.addEventListener("message", () => void queryClient.refetchQueries({ queryKey: sessionQuery.queryKey }))

  return {
    reauthenticate,
    async sessionChanged() {
      otherTabs.postMessage(null)
      await reloadSession(queryClient)
    },
    disconnect() {
      unsubscribe()
      apiClient.interceptors.response.eject(unauthenticatedCommands)
      otherTabs.close()
    }
  }
}

function requireSessionSync(sessionSync: SessionSync | undefined): SessionSync {
  if (!sessionSync) throw new Error("The router provider must supply session sync.")
  return sessionSync
}

/**
 * After signing in or out: reloads the session in this tab, tells the other open tabs to reload
 * theirs, drops the previous identity's reads, then replaces the current page with `href`. `href`
 * may carry a query, such as a sign-in's `returnTo`.
 */
export function useSessionChanged() {
  const router = useRouter()
  const sessionSync = requireSessionSync(router.options.context.sessionSync)
  return async (href: string) => {
    await sessionSync.sessionChanged()
    // The identity has already changed, so an unsaved form cannot keep this page open.
    await router.navigate({ href, replace: true, ignoreBlocker: true })
  }
}

/** After a 401 you handle yourself or an account-status event: reloads the session and re-checks the current page's access. */
export function useReauthenticate() {
  return requireSessionSync(useRouter().options.context.sessionSync).reauthenticate
}
