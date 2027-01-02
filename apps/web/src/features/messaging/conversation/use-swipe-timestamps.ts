import { type RefObject, useEffect, useRef } from "react"
import { TOUCH_SLOP, type TouchOrigin, touchMovement, touchOrigin } from "@/shared/ui/touch"

const MAX_OFFSET = 84

/** Reveal the time column by translating one composited timeline, not rerendering each message. */
export function useSwipeTimestamps(content: RefObject<HTMLDivElement | null>) {
  const suppressClick = useRef(false)

  useEffect(() => {
    const track = content.current
    const viewport = track?.closest<HTMLElement>('[data-slot="message-scroller-viewport"]')
    if (!track || !viewport) return
    let start: TouchOrigin | null = null
    let claimed = false
    let frame = 0
    let distance = 0

    function reset() {
      start = null
      claimed = false
      distance = 0
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      track?.removeAttribute("data-timestamps-dragging")
      track?.style.removeProperty("transform")
    }

    function touchStart(event: TouchEvent) {
      reset()
      suppressClick.current = false
      if (matchMedia("(width < 48rem)").matches) start = touchOrigin(event)
    }

    function touchMove(event: TouchEvent) {
      if (!start) return
      const movement = touchMovement(event, start)
      if (!movement || event.defaultPrevented) return reset()
      const { dx } = movement
      const dy = Math.abs(movement.dy)
      if (!claimed) {
        if (Math.max(Math.abs(dx), dy) < TOUCH_SLOP) return
        if (dx >= 0 || dy >= -dx) return reset()
        claimed = true
        suppressClick.current = true
        track?.setAttribute("data-timestamps-dragging", "")
      }
      event.preventDefault()
      distance = Math.max(0, Math.min(MAX_OFFSET, -dx))
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          if (track) track.style.transform = `translate3d(${-distance}px, 0, 0)`
        })
    }

    function touchEnd(event: TouchEvent) {
      if (claimed && event.cancelable) event.preventDefault()
      reset()
    }

    viewport.addEventListener("touchstart", touchStart, { passive: true })
    viewport.addEventListener("touchmove", touchMove, { passive: false })
    viewport.addEventListener("touchend", touchEnd, { passive: false })
    viewport.addEventListener("touchcancel", reset)
    return () => {
      reset()
      viewport.removeEventListener("touchstart", touchStart)
      viewport.removeEventListener("touchmove", touchMove)
      viewport.removeEventListener("touchend", touchEnd)
      viewport.removeEventListener("touchcancel", reset)
    }
  }, [content])

  return suppressClick
}
