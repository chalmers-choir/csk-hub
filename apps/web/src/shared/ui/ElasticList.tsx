import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "@/shared/utils"
import { elasticDistance } from "./elastic-distance"
import { SCROLL_EDGE_TOLERANCE } from "./scroll-top"

const EDGE = 24
const SLOP = 8

/** Rubber-band the page content on phones without refreshing any data. */
export function ElasticList({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current
    const scroller = element?.closest<HTMLElement>(".page-scroller")
    if (!element || !scroller) return
    let start: { id: number; x: number; y: number; top: boolean; bottom: boolean } | null = null
    let direction = 0
    let frame = 0
    let distance = 0
    let listening = false
    function syncMove() {
      if (!scroller) return
      const edge =
        scroller.scrollTop <= SCROLL_EDGE_TOLERANCE ||
        scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= SCROLL_EDGE_TOLERANCE
      const needed = Boolean(start) || edge
      if (needed === listening) return
      listening = needed
      if (needed) scroller.addEventListener("touchmove", touchMove, { passive: false })
      else scroller.removeEventListener("touchmove", touchMove)
    }

    function reset() {
      start = null
      direction = 0
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      syncMove()
      if (!element) return
      element.dataset.elasticList = "idle"
      element.style.removeProperty("transform")
    }

    function touchStart(event: TouchEvent) {
      reset()
      if (!element?.getClientRects().length || !scroller || !matchMedia("(width < 48rem)").matches) return
      if (event.touches.length !== 1) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
        return
      const touch = event.touches[0]
      if (touch.clientX <= EDGE || touch.clientX >= window.innerWidth - EDGE) return
      const top = scroller.scrollTop <= SCROLL_EDGE_TOLERANCE
      const bottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= SCROLL_EDGE_TOLERANCE
      if (!top && !bottom) return
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, top, bottom }
      syncMove()
    }

    function touchMove(event: TouchEvent) {
      if (!start) return
      const touch = event.touches[0]
      if (event.touches.length !== 1 || touch.identifier !== start.id || !event.cancelable) {
        reset()
        return
      }
      const dx = Math.abs(touch.clientX - start.x)
      const dy = touch.clientY - start.y
      if (!direction) {
        if (Math.max(dx, Math.abs(dy)) < SLOP) return
        if (dx >= Math.abs(dy) || (dy > 0 ? !start.top : !start.bottom)) {
          reset()
          return
        }
        direction = Math.sign(dy)
      }
      event.preventDefault()
      distance = direction * elasticDistance(Math.max(0, direction * dy))
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (!element) return
          if (element.dataset.elasticList !== "pulling") element.dataset.elasticList = "pulling"
          element.style.transform = `translate3d(0, ${distance}px, 0)`
        })
    }

    function touchEnd(event: TouchEvent) {
      if (direction && event.cancelable) event.preventDefault()
      reset()
    }

    syncMove()
    scroller.addEventListener("scroll", syncMove, { passive: true })
    scroller.addEventListener("touchstart", touchStart, { passive: true })
    scroller.addEventListener("touchend", touchEnd, { passive: false })
    scroller.addEventListener("touchcancel", reset)
    return () => {
      reset()
      scroller.removeEventListener("touchstart", touchStart)
      scroller.removeEventListener("scroll", syncMove)
      scroller.removeEventListener("touchmove", touchMove)
      scroller.removeEventListener("touchend", touchEnd)
      scroller.removeEventListener("touchcancel", reset)
    }
  }, [])

  return (
    <div
      ref={ref}
      data-elastic-list="idle"
      className={cn(
        "flex min-w-0 flex-col gap-6 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out data-[elastic-list=pulling]:transition-none data-[elastic-list=pulling]:will-change-transform",
        className
      )}
    >
      {children}
    </div>
  )
}
