import type { AnyRouter, ParsedLocation, RouterHistory } from "@tanstack/react-router"

/**
 * Opening a page below the one on screen, as a Post from News or from Home, moves forward, and returning moves back.
 * Sections lie side by side, so going from one to another doesn't move.
 */
export function pageDirection(from: string, to: string) {
  // The signed-in profile is /me, but its History uses the same canonical URL as any other member.
  const memberHistory = /^\/members\/[^/]+\/history$/u
  if (from === "/me" && memberHistory.test(to)) return "forward"
  if (to === "/me" && memberHistory.test(from)) return "back"
  if (isBelow(to, from)) return "forward"
  if (isBelow(from, to)) return "back"
  return null
}

function isBelow(page: string, above: string) {
  const isSection = page.lastIndexOf("/") === 0
  return !isSection && page.startsWith(above === "/" ? "/" : `${above}/`)
}

const historyTraversals = new WeakMap<AnyRouter, string>()

/** A page restored by the browser should be visible immediately, including its list reveals. */
export function revealPage(router: AnyRouter, entryKey: string | undefined) {
  return entryKey === undefined || historyTraversals.get(router) !== entryKey
}

/**
 * Has the browser move from page to page, as `shared/ui/page-movement.css` says for each direction.
 *
 * The router starts the transition rather than React's `<ViewTransition>`: it renders pages from an external store,
 * which React always updates at once, so React's component never sees a navigation it could animate.
 */
export function movePages(router: AnyRouter) {
  // TanStack falls back to an untyped transition without calling types() when typed transitions
  // are unsupported. Our styles require types, so leave transitions off in such browsers.
  const typedTransitions = window.CSS?.supports?.("selector(:active-view-transition-type(a))")
  let appNavigationKey: string | undefined
  // Native history traversals can already animate (notably an iPhone edge swipe).
  // Subscribe before the router mounts, and scope permission to this exact history entry.
  const history: RouterHistory = router.history
  const unsubscribe = history.subscribe(({ action, location }) => {
    if (action.type === "PUSH" || action.type === "REPLACE") {
      appNavigationKey = location.state.__TSR_key
      historyTraversals.delete(router)
    } else {
      appNavigationKey = undefined
      if (location.state.__TSR_key) historyTraversals.set(router, location.state.__TSR_key)
    }
  })

  function types({ fromLocation, toLocation }: { fromLocation?: ParsedLocation; toLocation: ParsedLocation }) {
    if (!appNavigationKey || appNavigationKey !== toLocation.state.__TSR_key) return false
    appNavigationKey = undefined
    // A loading state is already in the new page's place, so the page fills it in without moving.
    const loadingShown = router.state.matches.some(({ status }) => status === "pending")
    if (loadingShown || document.hidden || !fromLocation) return false
    const direction = pageDirection(fromLocation.pathname, toLocation.pathname)
    return direction ? [direction] : false
  }

  router.update({ ...router.options, defaultViewTransition: typedTransitions ? { types } : false })
  return () => {
    unsubscribe()
    historyTraversals.delete(router)
  }
}
