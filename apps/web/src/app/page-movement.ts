import type { AnyRouter, ParsedLocation, RouterHistory } from "@tanstack/react-router"
import { breadcrumbOrigin, referenceOrigin } from "@/core/navigation/reference-origin"

/**
 * Opening a page below the one on screen, as a Post from News or from Home, moves forward, and returning moves back.
 * Sections lie side by side, so going from one to another doesn't move.
 */
export function pageDirection(from: string, to: string) {
  if (isBelow(to, from)) return "forward"
  if (isBelow(from, to)) return "back"
  return null
}

function isBelow(page: string, above: string) {
  const isSection = page.lastIndexOf("/") === 0
  return !isSection && page.startsWith(above === "/" ? "/" : `${above}/`)
}

const historyTraversals = new WeakMap<AnyRouter, string>()
const detailOrigins = new WeakMap<
  AnyRouter,
  Map<string, NonNullable<ReturnType<typeof referenceOrigin>["referenceOrigin"]>>
>()
const referenceReturns = new WeakMap<AnyRouter, { href: string; index: number; expiresAt: number }>()

/** An ordinary list link has no reference state. Remember its safe prior entry only for this exact
 * detail history key so a mobile back control restores filters, source page and its scroll position.
 */
export function detailBackOrigin(router: AnyRouter, location: Pick<ParsedLocation, "pathname" | "state">) {
  const explicit = breadcrumbOrigin(location)
  if (explicit) return explicit
  const key = location.state.__TSR_key
  const origin = key && detailOrigins.get(router)?.get(key)
  if (!origin) return undefined
  return breadcrumbOrigin({ pathname: location.pathname, state: { ...location.state, referenceOrigin: origin } })
}

function isReadingDetail(pathname: string) {
  return /^\/(news|events)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/discussion)?\/?$/i.test(
    pathname
  )
}

/** Remember just the breadcrumb's destination, not every browser history traversal. */
export function returnToReference(router: AnyRouter, origin: NonNullable<ReturnType<typeof breadcrumbOrigin>>) {
  referenceReturns.set(router, {
    href: origin.href,
    index: router.history.location.state.__TSR_index + (origin.canGoBack ? -1 : 1),
    // A blocked or abandoned navigation must not animate a later native swipe.
    expiresAt: performance.now() + 2_000
  })
  if (origin.canGoBack) router.history.back()
  else void router.navigate({ href: origin.href })
}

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
  let referenceReturnKey: string | undefined
  // Native history traversals can already animate (notably an iPhone edge swipe).
  // Subscribe before the router mounts, and scope permission to this exact history entry.
  const history: RouterHistory = router.history
  let previous = history.location
  const origins = new Map<string, NonNullable<ReturnType<typeof referenceOrigin>["referenceOrigin"]>>()
  detailOrigins.set(router, origins)
  const unsubscribe = history.subscribe(({ action, location }) => {
    const key = location.state.__TSR_key
    if (action.type === "PUSH" && key && isReadingDetail(location.pathname)) {
      const origin = referenceOrigin(previous).referenceOrigin
      if (origin) {
        origins.set(key, origin)
        if (origins.size > 32) {
          const oldest = origins.keys().next().value
          if (oldest) origins.delete(oldest)
        }
      }
    } else if (action.type === "REPLACE" && key) {
      // A replacement does not have the previously shown page beneath it in history.
      origins.delete(key)
    }
    previous = location
    const returning = referenceReturns.get(router)
    referenceReturns.delete(router)
    if (
      returning?.href === location.href &&
      returning.index === location.state.__TSR_index &&
      returning.expiresAt >= performance.now()
    ) {
      appNavigationKey = key
      referenceReturnKey = key
      // Reveal only once: the page transition animates the restored content, not its list items.
      if (key) historyTraversals.set(router, key)
    } else if (action.type === "PUSH" || action.type === "REPLACE") {
      appNavigationKey = key
      referenceReturnKey = undefined
      historyTraversals.delete(router)
    } else {
      appNavigationKey = undefined
      referenceReturnKey = undefined
      if (key) historyTraversals.set(router, key)
    }
  })

  function types({ fromLocation, toLocation }: { fromLocation?: ParsedLocation; toLocation: ParsedLocation }) {
    if (!appNavigationKey || appNavigationKey !== toLocation.state.__TSR_key) return false
    appNavigationKey = undefined
    const returning = referenceReturnKey === toLocation.state.__TSR_key
    referenceReturnKey = undefined
    if (document.hidden || !fromLocation) return false
    if (returning) return ["reference-back"]
    // An internal reference can cross sections or open a sibling detail; animate only the fresh link's own entry.
    const origin = breadcrumbOrigin(toLocation)
    if (origin?.canGoBack && origin.href === fromLocation.href) return ["reference"]
    // A loading state is already in the new page's place, so ordinary navigation fills it in without moving.
    if (router.state.matches.some(({ status }) => status === "pending")) return false
    const direction = pageDirection(fromLocation.pathname, toLocation.pathname)
    return direction ? [direction] : false
  }

  router.update({ ...router.options, defaultViewTransition: typedTransitions ? { types } : false })
  return () => {
    unsubscribe()
    historyTraversals.delete(router)
    referenceReturns.delete(router)
    detailOrigins.delete(router)
  }
}
