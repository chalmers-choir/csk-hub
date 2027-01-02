import { useEffect, useState } from "react"

/** Shorter movements don't count, so an unsteady finger doesn't make the navigation jump back and forth. */
const MIN_MOVEMENT_PX = 8

/**
 * Collapsed once the page scrolls down past the top; restored on the way up, after navigating, or on request.
 * With `pageOnly`, scrolling a pane inside the page or a dialog leaves it as it is.
 */
export function useCollapseOnScroll(pathname: string | null, { pageOnly = false } = {}) {
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    // Scroll events from inner panes are captured too, each tracked against its own last position.
    const lastPositions = new WeakMap<object, number>()
    const onScroll = (event: Event) => {
      if (pageOnly && event.target instanceof Element) return
      const source = event.target instanceof Element ? event.target : window
      const y = source instanceof Element ? source.scrollTop : window.scrollY
      const nearTop = y <= 24
      const movement = y - (lastPositions.get(source) ?? 0)
      if (!nearTop && Math.abs(movement) < MIN_MOVEMENT_PX) return
      lastPositions.set(source, y)
      if (document.body.hasAttribute("data-mobile-text-editing")) return
      if (movement !== 0) setCollapsed(!nearTop && movement > 0)
    }
    document.addEventListener("scroll", onScroll, { capture: true, passive: true })
    return () => document.removeEventListener("scroll", onScroll, { capture: true })
  }, [pageOnly])

  // Expanding is a response to navigation itself.
  const [shownPathname, setShownPathname] = useState(pathname)
  if (pathname !== shownPathname) {
    setShownPathname(pathname)
    setCollapsed(false)
  }

  return [collapsed, setCollapsed] as const
}
