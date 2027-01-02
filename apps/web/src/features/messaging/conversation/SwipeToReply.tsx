import { ReplyIcon } from "lucide-react"
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react"
import { cn } from "@/shared/utils"

const THRESHOLD = 44
const MAX_OFFSET = 64
const EDGE = 24
const HOLD_MS = 450
const SLOP = 8

/** Claim a horizontal touch after direction is clear, but leave ordinary scroll, pinch and edge navigation native. */
export function SwipeToReply({
  anchor,
  onReply,
  onLongPress,
  children
}: {
  anchor: RefObject<HTMLDivElement | null>
  onReply?: () => void
  onLongPress?: () => void
  children: ReactNode
}) {
  const suppressClick = useRef(false)
  const held = useRef(false)
  const [offset, setOffset] = useState(0)
  const canReply = useEffectEvent(() => Boolean(onReply))
  const canHold = useEffectEvent(() => Boolean(onLongPress))
  const reply = useEffectEvent(() => onReply?.())
  const openReactions = useEffectEvent(() => onLongPress?.())

  useEffect(() => {
    const element = anchor.current
    if (!element) return
    let start: { id: number; x: number; y: number } | null = null
    let claimed = false
    let distance = 0
    let hold: ReturnType<typeof setTimeout> | undefined

    function clearHold() {
      clearTimeout(hold)
      hold = undefined
    }

    function reset() {
      start = null
      claimed = false
      distance = 0
      held.current = false
      clearHold()
      setOffset(0)
    }

    function touchStart(event: TouchEvent) {
      reset()
      suppressClick.current = false
      if ((!canReply() && !canHold()) || event.touches.length !== 1) return
      const touch = event.touches[0]
      if (touch.clientX <= EDGE || touch.clientX >= window.innerWidth - EDGE) return
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
      // A link or quoted message keeps its usual touch actions.
      if (canHold() && !(event.target instanceof Element && event.target.closest("a, button"))) {
        hold = setTimeout(() => {
          if (!start || claimed) return
          held.current = true
          suppressClick.current = true
          openReactions()
        }, HOLD_MS)
      }
    }

    function touchMove(event: TouchEvent) {
      if (!start) return
      const touch = event.touches[0]
      if (event.touches.length !== 1 || touch.identifier !== start.id || !event.cancelable) {
        reset()
        return
      }
      if (held.current) {
        event.preventDefault()
        return
      }
      const dx = touch.clientX - start.x
      const dy = Math.abs(touch.clientY - start.y)
      if (Math.max(Math.abs(dx), dy) > SLOP) clearHold()
      if (!claimed) {
        if (Math.max(Math.abs(dx), dy) < SLOP) return
        if (!canReply() || dy >= Math.abs(dx)) {
          reset()
          return
        }
        claimed = true
        suppressClick.current = true
      }
      // In iOS the native scroller can cancel Pointer Events before the swipe ends. A non-passive
      // touchmove keeps the recognized horizontal gesture intact, without blocking vertical scroll.
      event.preventDefault()
      distance = dx
      setOffset(Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx)))
    }

    function touchEnd(event: TouchEvent) {
      const shouldReply = claimed && Math.abs(distance) >= THRESHOLD && canReply()
      if ((claimed || held.current) && event.cancelable) event.preventDefault()
      reset()
      if (shouldReply) reply()
    }

    function contextMenu(event: Event) {
      if (hold !== undefined || held.current || claimed) event.preventDefault()
    }

    element.addEventListener("touchstart", touchStart, { passive: true })
    element.addEventListener("touchmove", touchMove, { passive: false })
    element.addEventListener("touchend", touchEnd, { passive: false })
    element.addEventListener("touchcancel", reset)
    element.addEventListener("contextmenu", contextMenu)
    return () => {
      clearHold()
      element.removeEventListener("touchstart", touchStart)
      element.removeEventListener("touchmove", touchMove)
      element.removeEventListener("touchend", touchEnd)
      element.removeEventListener("touchcancel", reset)
      element.removeEventListener("contextmenu", contextMenu)
    }
  }, [anchor])

  return (
    <div
      ref={anchor}
      className={cn(
        "relative max-w-full",
        onLongPress && "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
      )}
      onClickCapture={(event) => {
        if (!suppressClick.current || event.detail === 0) return
        suppressClick.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
      data-swipe-to-reply=""
    >
      {offset !== 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
            offset < 0 ? "right-2" : "left-2",
            Math.abs(offset) >= THRESHOLD && "text-primary"
          )}
        >
          <ReplyIcon className="size-5" />
        </span>
      )}
      <div
        className={cn(
          "relative max-w-full",
          offset === 0 && "transition-transform duration-150 motion-reduce:transition-none"
        )}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        data-swipe-bubble=""
      >
        {children}
      </div>
    </div>
  )
}
