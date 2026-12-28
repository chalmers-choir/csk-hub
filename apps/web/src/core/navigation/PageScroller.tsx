import type { ReactNode } from "react"

const PAGE_SCROLLER_ID = "page"
/** Finds the pane; the router scrolls it to the top on navigation and restores it on the way back. */
export const PAGE_SCROLLER = `[data-scroll-restoration-id="${PAGE_SCROLLER_ID}"]`

/**
 * Below `md` the signed-in page scrolls in this pane, not in the window, and the quick-access bar sits outside it.
 * iOS can lose track of where fixed and sticky elements belong while the window scrolls, and leave them in the middle of
 * the screen. Keep one pixel of overflow even on short pages: WebKit may otherwise hand the gesture to the document.
 * Containment keeps edge gestures in the pane. From `md` up the pane takes no part in the layout and the window scrolls.
 */
export function PageScroller({ children }: { children: ReactNode }) {
  return (
    <div
      data-scroll-restoration-id={PAGE_SCROLLER_ID}
      className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto max-md:relative max-md:overscroll-y-contain max-md:after:pointer-events-none max-md:after:absolute max-md:after:top-full max-md:after:size-px max-md:has-data-full-screen:overflow-hidden max-md:has-data-full-screen:after:hidden md:contents"
    >
      {children}
    </div>
  )
}

/** How far the page is scrolled, whichever of the two scrolls it. */
export function pageScrollTop() {
  return window.scrollY || (document.querySelector(PAGE_SCROLLER)?.scrollTop ?? 0)
}
