import type { ReactNode } from "react"

const PAGE_SCROLLER_ID = "page"
/** Finds the pane; the router scrolls it to the top on navigation and restores it on the way back. */
export const PAGE_SCROLLER = `[data-scroll-restoration-id="${PAGE_SCROLLER_ID}"]`

/**
 * Below `md` the signed-in page scrolls in this pane, not in the window, and both navigation bars sit outside it.
 * iOS can lose track of where fixed and sticky elements belong while the window scrolls, and leave them in the middle of
 * the screen. From `md` up the pane takes no part in the layout and the window scrolls.
 */
export function PageScroller({ children }: { children: ReactNode }) {
  return (
    <div
      data-scroll-restoration-id={PAGE_SCROLLER_ID}
      className="page-scroller flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto md:contents"
    >
      {children}
    </div>
  )
}

/** How far the page is scrolled, whichever of the two scrolls it. */
export function pageScrollTop() {
  return window.scrollY || (document.querySelector(PAGE_SCROLLER)?.scrollTop ?? 0)
}
