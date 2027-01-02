import { useLocation, useMatches, useRouter } from "@tanstack/react-router"
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react"
import { useVisibleViewport } from "@/shared/hooks/use-visible-viewport"
import { DetailFooterSlot } from "@/shared/layouts/DetailFooter"
import {
  finishSkeletonArrival,
  pageSkeleton,
  revealPage,
  showPageSkeleton,
  subscribePageSkeleton
} from "@/app/page-movement"
import { PagePendingContext } from "@/app/PagePending"
import { pageHasFullScreenDetail } from "@/core/navigation/breadcrumbs"
import { RevealPageContext } from "@/shared/ui/Reveal"

const PAGE_SCROLLER_ID = "page"
/** Finds the pane; the router scrolls it to the top on navigation and restores it on the way back. */
export const PAGE_SCROLLER = `[data-scroll-restoration-id="${PAGE_SCROLLER_ID}"]`

/**
 * Below `md` the signed-in page scrolls in this pane, not in the window, and both navigation bars sit outside it.
 * iOS can lose track of where fixed and sticky elements belong while the window scrolls, and leave them in the middle of
 * the screen. From `md` up the pane takes no part in the layout and the window scrolls.
 */
export function PageScroller({ children }: { children: ReactNode }) {
  const names = usePageNames()
  const fullScreenDetail = useMatches({ select: pageHasFullScreenDetail })
  const phone = useSyncExternalStore(subscribeToPhoneWidth, isPhoneWidth, () => false)
  const mobileDetail = phone && fullScreenDetail
  const viewport = useRef<HTMLDivElement>(null)
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  useVisibleViewport(viewport, mobileDetail)
  const router = useRouter()
  const entryKey = useLocation({ select: (location) => location.state.__TSR_key })
  const locationPath = useLocation({ select: (location) => location.pathname })
  const pendingPath = useMatches({
    select: (matches) => (matches.some(({ status }) => status === "pending") ? matches.at(-1)?.pathname : undefined)
  })
  const skeleton = useSyncExternalStore(
    (notify) => subscribePageSkeleton(router, notify),
    () => pageSkeleton(router)
  )
  const showSkeleton = (pathname: string) => {
    if (pathname.replace(/\/$/, "") === locationPath.replace(/\/$/, "")) showPageSkeleton(router, entryKey)
  }
  // TanStack publishes route pending UI before its final view transition. Animate that first paint instead.
  useLayoutEffect(() => {
    if (pendingPath?.replace(/\/$/, "") === locationPath.replace(/\/$/, "")) showPageSkeleton(router, entryKey)
  }, [pendingPath, locationPath, router, entryKey])
  return (
    <DetailFooterSlot.Provider value={mobileDetail ? { target: footer } : null}>
      <div ref={viewport} className="contents" data-detail-viewport={mobileDetail ? "" : undefined}>
        <div
          style={names as CSSProperties}
          data-scroll-restoration-id={PAGE_SCROLLER_ID}
          data-full-screen-detail={fullScreenDetail ? "" : undefined}
          data-page-skeleton-arrival={skeleton?.key === entryKey ? skeleton?.arrival : undefined}
          onAnimationEnd={(event) => {
            if (entryKey && event.animationName === "pending-page-arrive") finishSkeletonArrival(router, entryKey)
          }}
          className="page-scroller flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto md:contents"
        >
          <PagePendingContext.Provider value={showSkeleton}>
            <RevealPageContext.Provider
              value={(!skeleton || skeleton.key !== entryKey) && revealPage(router, entryKey)}
            >
              {children}
            </RevealPageContext.Provider>
          </PagePendingContext.Provider>
        </div>
        {mobileDetail ? <div ref={setFooter} data-detail-footer="" /> : null}
      </div>
    </DetailFooterSlot.Provider>
  )
}

const phoneWidth = "(width < 48rem)"
function isPhoneWidth() {
  return window.matchMedia(phoneWidth).matches
}

function subscribeToPhoneWidth(notify: () => void) {
  const media = window.matchMedia(phoneWidth)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

/** Names for the page and the screen shown, by which `globals.css` tells the old one from the new one as they move. */
function usePageNames() {
  const name = (routeId = "") => `page${routeId.replace(/\W+/g, "-")}`
  return {
    "--screen-name": useMatches({ select: (matches) => name(matches.at(-1)?.routeId) }),
    "--page-name": useMatches({
      select: (matches) => name(matches.findLast(({ staticData }) => !staticData.pane)?.routeId)
    })
  }
}

/** How far the page is scrolled, whichever of the two scrolls it. */
export function pageScrollTop() {
  return window.scrollY || (document.querySelector(PAGE_SCROLLER)?.scrollTop ?? 0)
}

/** The desktop inbox owns a separate scrolling list; ordinary desktop pages scroll the window. */
export function scrollPageToTop() {
  const pane = document.querySelector<HTMLElement>(PAGE_SCROLLER)
  const target = window.matchMedia("(width < 48rem)").matches
    ? pane
    : pane?.querySelector<HTMLElement>("[data-page-scroll-target]")
  const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
  ;(target ?? window).scrollTo({ top: 0, behavior })
}
