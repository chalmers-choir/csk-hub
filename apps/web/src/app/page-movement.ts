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
type Arrival = "forward" | "back" | "reference" | "reference-back" | "section"
const arrivals = new WeakMap<AnyRouter, { key: string; type: Arrival; started: boolean }>()

type LoadingPage = { key: string; arrival?: Arrival }
const loadingPages = new WeakMap<AnyRouter, LoadingPage>()
const loadingListeners = new WeakMap<AnyRouter, Set<() => void>>()

export function pageSkeleton(router: AnyRouter) {
  return loadingPages.get(router)
}

export function subscribePageSkeleton(router: AnyRouter, listener: () => void) {
  const listeners = loadingListeners.get(router) ?? new Set()
  loadingListeners.set(router, listeners)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notifyLoading(router: AnyRouter) {
  loadingListeners.get(router)?.forEach((listener) => listener())
}

/** The first visible loading page consumes the arrival, not a background or inline loading indicator. */
export function showPageSkeleton(router: AnyRouter, entryKey: string | undefined) {
  if (!entryKey || router.latestLocation.state.__TSR_key !== entryKey || pageSkeleton(router)?.key === entryKey)
    return undefined
  const arrival = arrivals.get(router)
  const type = arrival?.key === entryKey && !arrival.started && !document.hidden ? arrival.type : undefined
  if (type && arrival) arrival.started = true
  loadingPages.set(router, { key: entryKey, arrival: type })
  notifyLoading(router)
  return type
}

export function finishSkeletonArrival(router: AnyRouter, key: string) {
  const page = pageSkeleton(router)
  if (page?.key !== key || !page.arrival) return
  loadingPages.set(router, { key })
  notifyLoading(router)
}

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

/** A restored page or a page that already showed a skeleton must not reveal its content again. */
export function revealPage(router: AnyRouter, entryKey: string | undefined) {
  return (
    entryKey === undefined || (historyTraversals.get(router) !== entryKey && pageSkeleton(router)?.key !== entryKey)
  )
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
    const from = previous
    previous = location
    if (loadingPages.delete(router)) notifyLoading(router)
    arrivals.delete(router)
    const returning = referenceReturns.get(router)
    referenceReturns.delete(router)
    if (
      returning?.href === location.href &&
      returning.index === location.state.__TSR_index &&
      returning.expiresAt >= performance.now()
    ) {
      appNavigationKey = key
      referenceReturnKey = key
      if (key) arrivals.set(router, { key, type: "reference-back", started: false })
      // Reveal only once: the page transition animates the restored content, not its list items.
      if (key) historyTraversals.set(router, key)
    } else if (action.type === "PUSH" || action.type === "REPLACE") {
      appNavigationKey = key
      referenceReturnKey = undefined
      historyTraversals.delete(router)
      if (key && from.pathname !== location.pathname) {
        const origin = breadcrumbOrigin(location)
        const type =
          origin?.canGoBack && origin.href === from.href
            ? "reference"
            : (pageDirection(from.pathname, location.pathname) ?? "section")
        arrivals.set(router, { key, type, started: false })
      }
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
    if (document.hidden || !fromLocation || pageSkeleton(router)?.key === toLocation.state.__TSR_key) return false
    // Pending routes are already on screen; their first arrival is handled when the skeleton mounts.
    if (router.state.matches.some(({ status }) => status === "pending")) return false
    const origin = breadcrumbOrigin(toLocation)
    const type = returning
      ? "reference-back"
      : origin?.canGoBack && origin.href === fromLocation.href
        ? "reference"
        : pageDirection(fromLocation.pathname, toLocation.pathname)
    if (!type) return false
    const arrival = arrivals.get(router)
    if (arrival && arrival.key === toLocation.state.__TSR_key) arrival.started = true
    return [type]
  }

  router.update({ ...router.options, defaultViewTransition: typedTransitions ? { types } : false })
  return () => {
    unsubscribe()
    historyTraversals.delete(router)
    if (loadingPages.delete(router)) notifyLoading(router)
    arrivals.delete(router)
    referenceReturns.delete(router)
    detailOrigins.delete(router)
  }
}
