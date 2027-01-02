import { ReplyIcon } from "lucide-react"
import { type ReactNode, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react"
import { TOUCH_SLOP, type TouchOrigin, touchMovement, touchOrigin } from "@/shared/ui/touch"
import { cn } from "@/shared/utils"

const THRESHOLD = 44
const MAX_OFFSET = 64
const HOLD_MS = 450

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
    let start: TouchOrigin | null = null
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
      if (!canReply() && !canHold()) return
      start = touchOrigin(event)
      if (!start) return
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
      const movement = touchMovement(event, start)
      if (!movement) return reset()
      if (held.current) {
        event.preventDefault()
        return
      }
      const { dx } = movement
      const dy = Math.abs(movement.dy)
      if (Math.max(Math.abs(dx), dy) > TOUCH_SLOP) clearHold()
      if (!claimed) {
        if (Math.max(Math.abs(dx), dy) < TOUCH_SLOP) return
        if (!canReply() || dx <= 0 || dy >= dx) return reset()
        claimed = true
        suppressClick.current = true
      }
      // In iOS the native scroller can cancel Pointer Events before the swipe ends. A non-passive
      // touchmove keeps the recognized horizontal gesture intact, without blocking vertical scroll.
      event.preventDefault()
      distance = dx
      setOffset(Math.max(0, Math.min(MAX_OFFSET, dx)))
    }

    function touchEnd(event: TouchEvent) {
      const shouldReply = claimed && distance >= THRESHOLD && canReply()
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
            "left-2",
            offset >= THRESHOLD && "text-primary"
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
