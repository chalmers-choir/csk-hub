import { ReplyIcon } from "lucide-react"
import { type PointerEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { cn } from "@/shared/utils"

const THRESHOLD = 48
const MAX_OFFSET = 64
const EDGE = 24
const HOLD_MS = 450
const SLOP = 8

type Gesture = { pointer: number; x: number; y: number; dragging: boolean; held: boolean }

/** Slide toward the middle of the conversation, leaving vertical scroll and native edge gestures alone. */
export function SwipeToReply({
  anchor,
  own,
  onReply,
  onLongPress,
  children
}: {
  anchor: RefObject<HTMLDivElement | null>
  own: boolean
  onReply?: () => void
  onLongPress?: () => void
  children: ReactNode
}) {
  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clearHold = () => {
    clearTimeout(hold.current)
    hold.current = undefined
  }
  useEffect(() => clearHold, [])
  const [offset, setOffset] = useState(0)
  const direction = own ? -1 : 1

  function start(event: PointerEvent<HTMLDivElement>) {
    suppressClick.current = false
    clearHold()
    if (!onReply || event.pointerType !== "touch" || !event.isPrimary) return
    if (event.clientX < EDGE || event.clientX > window.innerWidth - EDGE) return
    const active = { pointer: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, held: false }
    gesture.current = active
    // Keep native link/quote actions on a tap or hold; holding the bubble opens reactions.
    if (onLongPress && !(event.target instanceof Element && event.target.closest("a, button"))) {
      hold.current = setTimeout(() => {
        if (gesture.current !== active || active.dragging) return
        active.held = true
        suppressClick.current = true
        onLongPress()
      }, HOLD_MS)
    }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId || active.held) return
    const dx = (event.clientX - active.x) * direction
    const dy = Math.abs(event.clientY - active.y)
    if (Math.abs(dx) > SLOP || dy > SLOP) clearHold()
    if (!active.dragging) {
      if (dy > SLOP && dy >= Math.abs(dx)) {
        gesture.current = null
        return
      }
      if (dx < SLOP || dx <= dy) return
      active.dragging = true
      event.currentTarget.setPointerCapture(event.pointerId)
      suppressClick.current = true
    }
    setOffset(Math.min(MAX_OFFSET, Math.max(0, dx)))
  }

  function end(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    gesture.current = null
    clearHold()
    setOffset(0)
    if (!cancelled && active.dragging && (event.clientX - active.x) * direction >= THRESHOLD) onReply?.()
  }

  return (
    <div
      ref={anchor}
      className={cn(
        "relative max-w-full",
        onReply && "[touch-action:pan-y_pinch-zoom]",
        onLongPress && "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]"
      )}
      onContextMenu={(event) => {
        if (gesture.current?.held || (hold.current !== undefined && gesture.current)) event.preventDefault()
      }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={(event) => end(event)}
      onPointerCancel={(event) => end(event, true)}
      onLostPointerCapture={(event) => end(event, true)}
      onClickCapture={(event) => {
        if (!suppressClick.current || event.detail === 0) return
        suppressClick.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
      data-swipe-to-reply=""
    >
      {offset > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
            own ? "right-2" : "left-2",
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
        style={{ transform: offset ? `translateX(${offset * direction}px)` : undefined }}
      >
        {children}
      </div>
    </div>
  )
}
