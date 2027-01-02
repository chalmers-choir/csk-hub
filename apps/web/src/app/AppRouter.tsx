import type { QueryClient } from "@tanstack/react-query"
import { createRouter, type RouterHistory, RouterProvider } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import type { SessionSync } from "@/core/auth/session-sync"
import { useLocale } from "@/core/i18n/I18nProvider"
import { type Translator, useTranslations } from "@/core/i18n/translations"
import { PAGE_SCROLLER } from "@/app/shell/PageScroller"
import { NotFoundScreen, PendingScreen, RouteError } from "./ErrorScreens"
import { routeTree } from "./routeTree.gen"

/**
 * Query strings stay plain text instead of TanStack Router's JSON values, for two reasons. A signed
 * OAuth request (`sig`, `exp`, repeated `ba_param`) must reach the API exactly as signed, and
 * bookmarked addresses such as `?year=2025` keep their meaning. A repeated key becomes a list, so it
 * survives the round trip. Each route's `validateSearch` turns the text into typed values.
 */
export function parseSearch(search: string): Record<string, unknown> {
  const parsed: Record<string, string | string[]> = {}
  for (const [key, value] of new URLSearchParams(search)) {
    const previous = parsed[key]
    parsed[key] = previous === undefined ? value : [...(Array.isArray(previous) ? previous : [previous]), value]
  }
  return parsed
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search))
    for (const item of Array.isArray(value) ? value : [value])
      if (item !== undefined && item !== null) params.append(key, String(item))
  const query = params.toString()
  return query ? `?${query}` : ""
}

/**
 * The web app's router. A link's destination code and data load on intent (hover, focus or touch);
 * cached data decides freshness, so the router keeps no separate preload cache.
 * `AppRouterProvider` adds `sessionSync` once connected and keeps `t` in step with locale changes.
 */
export function createAppRouter(queryClient: QueryClient, { history, t }: { history?: RouterHistory; t: Translator }) {
  return createRouter({
    routeTree,
    history,
    context: { queryClient, t },
    defaultPreload: "intent",
    // Leaves out links that only pass under the pointer while the page scrolls. A touch preloads at once.
    defaultPreloadDelay: 100,
    defaultPreloadStaleTime: 0,
    defaultPendingMs: 150,
    // Long enough not to flicker; the default holds back a page that is ready for half a second.
    defaultPendingMinMs: 200,
    defaultPendingComponent: PendingScreen,
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFoundScreen,
    scrollRestoration: true,
    scrollToTopSelectors: [PAGE_SCROLLER],
    parseSearch,
    stringifySearch
  })
}

type AppRouter = ReturnType<typeof createAppRouter>

/**
 * Keeps the position of the page being left while the next one loads. The loading page is shorter, which scrolls it up.
 * The router saves that as the old page's position if the member goes back or on before the load is done.
 */
function useKeepScrollWhileLeaving(router: AppRouter) {
  useEffect(() => {
    const onScroll = (event: Event) => {
      const shown = router.state.resolvedLocation
      if (shown && shown.state.__TSR_key !== router.latestLocation.state.__TSR_key) event.stopPropagation()
    }
    // The router listens on the document, so the window hears it first.
    window.addEventListener("scroll", onScroll, { capture: true, passive: true })
    return () => window.removeEventListener("scroll", onScroll, { capture: true })
  }, [router])
}

/**
 * Renders the router with the session sync and the active locale's translator, and retitles the
 * page when the locale changes.
 */
export function AppRouterProvider({ router, sessionSync }: { router: AppRouter; sessionSync: SessionSync }) {
  const t = useTranslations()
  const locale = useLocale()
  const titled = useRef(locale)
  useKeepScrollWhileLeaving(router)
  useEffect(() => {
    if (titled.current === locale) return
    titled.current = locale
    // Runs each route's `head` again, with the new translator; the reads come from the cache.
    void router.invalidate()
  }, [router, locale])
  return <RouterProvider router={router} context={{ sessionSync, t }} />
}

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter
  }
}
