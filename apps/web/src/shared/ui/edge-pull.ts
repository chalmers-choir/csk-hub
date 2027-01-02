import { elasticDistance } from "./elastic-distance"
import { atScrollBottom, atScrollTop, SCROLL_EDGE_TOLERANCE } from "./scroll-top"
import { TOUCH_SLOP, type TouchOrigin, touchMovement, touchOrigin } from "./touch"

type EdgePullHandlers = {
  canPull: () => boolean
  onStart?: () => void
  /** At most once a frame. Positive when pulled down from the top, negative when pulled up from the bottom. */
  onPull: (distance: number) => void
  /** The distance at release, or 0 when the pull was cancelled. */
  onEnd: (distance: number) => void
}

/** Follows a finger that pulls the content beyond the top or bottom of its page. Returns the cleanup. */
export function listenToEdgePull(element: HTMLElement, { canPull, onStart, onPull, onEnd }: EdgePullHandlers) {
  // The page pane includes the blank gutter below a short or fully scrolled list.
  const pane = element.closest<HTMLElement>(".page-scroller") ?? element
  let origin: TouchOrigin | null = null
  let direction = 0
  let distance = 0
  let frame = 0
  let listening = false

  function syncMove() {
    // Safari can latch a touch to native scrolling before a listener installed in touchstart
    // is recognized. Keep the listener installed at the edges, but remove it during ordinary scrolling.
    const atEdge =
      pane.scrollTop <= SCROLL_EDGE_TOLERANCE ||
      pane.scrollHeight - pane.clientHeight - pane.scrollTop <= SCROLL_EDGE_TOLERANCE
    const needed = origin !== null || atEdge
    if (needed === listening) return
    listening = needed
    if (needed) pane.addEventListener("touchmove", touchMove, { passive: false })
    else pane.removeEventListener("touchmove", touchMove)
  }

  function finish(released: number) {
    const pulling = direction !== 0
    origin = null
    direction = 0
    distance = 0
    cancelAnimationFrame(frame)
    frame = 0
    syncMove()
    if (pulling) onEnd(released)
  }

  const cancel = () => finish(0)

  function touchStart(event: TouchEvent) {
    cancel()
    const visible = element.getClientRects().length > 0
    if (!visible || !canPull() || !(atScrollTop(element) || atScrollBottom(element))) return
    if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
      return
    origin = touchOrigin(event)
    syncMove()
  }

  function touchMove(event: TouchEvent) {
    if (!origin) return
    const movement = touchMovement(event, origin)
    if (!movement || !canPull()) return cancel()
    const { dx, dy } = movement
    if (!direction) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < TOUCH_SLOP) return
      const sideways = Math.abs(dx) >= Math.abs(dy)
      const beyondEdge = dy > 0 ? atScrollTop(element) : atScrollBottom(element)
      if (sideways || !beyondEdge) return cancel()
      direction = Math.sign(dy)
      onStart?.()
    }
    event.preventDefault()
    distance = direction * elasticDistance(Math.max(0, direction * dy))
    frame ||= requestAnimationFrame(() => {
      frame = 0
      onPull(distance)
    })
  }

  function touchEnd(event: TouchEvent) {
    if (direction && event.cancelable) event.preventDefault()
    finish(distance)
  }

  syncMove()
  pane.addEventListener("scroll", syncMove, { passive: true })
  pane.addEventListener("touchstart", touchStart, { passive: true })
  pane.addEventListener("touchend", touchEnd, { passive: false })
  pane.addEventListener("touchcancel", cancel)
  return () => {
    cancelAnimationFrame(frame)
    pane.removeEventListener("scroll", syncMove)
    pane.removeEventListener("touchstart", touchStart)
    pane.removeEventListener("touchmove", touchMove)
    pane.removeEventListener("touchend", touchEnd)
    pane.removeEventListener("touchcancel", cancel)
  }
}
