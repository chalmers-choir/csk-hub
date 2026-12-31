import type { AnyRouter, ParsedLocation } from "@tanstack/react-router"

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

/**
 * Has the browser move from page to page, as `shared/ui/page-movement.css` says for each direction.
 *
 * The router starts the transition rather than React's `<ViewTransition>`: it renders pages from an external store,
 * which React always updates at once, so React's component never sees a navigation it could animate.
 */
export function movePages(router: AnyRouter) {
  let movedByBrowser = false
  // The browser may have animated the change itself, as after a swipe back on an iPhone.
  window.addEventListener("popstate", (event) => {
    movedByBrowser = event.hasUAVisualTransition
  })

  function types({ fromLocation, toLocation }: { fromLocation?: ParsedLocation; toLocation: ParsedLocation }) {
    const alreadyMoved = movedByBrowser
    movedByBrowser = false
    // A loading state is already in the new page's place, so the page fills it in without moving.
    const loadingShown = router.state.matches.some(({ status }) => status === "pending")
    if (alreadyMoved || loadingShown || document.hidden || !fromLocation) return false
    const direction = pageDirection(fromLocation.pathname, toLocation.pathname)
    return direction ? [direction] : false
  }

  router.update({ ...router.options, defaultViewTransition: { types } })
}
