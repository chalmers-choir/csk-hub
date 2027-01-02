import { useEffect, useEffectEvent, useRef, type ReactNode, type RefObject } from "react"
import { cn } from "@/shared/utils"
import { TOUCH_SLOP, touchMovement, touchOrigin, type TouchOrigin } from "./touch"

function isInteractive(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest("a, button, input, textarea, select, [contenteditable=true], [role=button]")
  )
}

/** Open an anchored action picker after a deliberate hold, without intercepting links or scrolling. */
export function PressHold({
  anchor,
  disabled,
  onHold,
  children,
  className
}: {
  anchor: RefObject<HTMLDivElement | null>
  disabled: boolean
  onHold: () => void
  children: ReactNode
  className?: string
}) {
  const held = useRef(false)
  const suppressClick = useRef(false)
  const canOpen = useEffectEvent(() => !disabled)
  const open = useEffectEvent(onHold)
  useEffect(() => {
    const element = anchor.current
    if (!element) return
    let start: TouchOrigin | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const reset = () => {
      clearTimeout(timer)
      timer = undefined
      start = null
      held.current = false
    }
    const touchStart = (event: TouchEvent) => {
      reset()
      suppressClick.current = false
      if (!canOpen() || isInteractive(event.target)) return
      start = touchOrigin(event)
      if (!start) return
      timer = setTimeout(() => {
        if (!start || !canOpen()) return
        held.current = true
        suppressClick.current = true
        open()
      }, 450)
    }
    const touchMove = (event: TouchEvent) => {
      if (!start) return
      if (held.current) {
        if (event.cancelable) event.preventDefault()
        return
      }
      const movement = touchMovement(event, start)
      if (!movement || Math.max(Math.abs(movement.dx), Math.abs(movement.dy)) > TOUCH_SLOP) reset()
    }
    const touchEnd = (event: TouchEvent) => {
      if (held.current && event.cancelable) event.preventDefault()
      reset()
    }
    element.addEventListener("touchstart", touchStart, { passive: true })
    element.addEventListener("touchmove", touchMove, { passive: false })
    element.addEventListener("touchend", touchEnd, { passive: false })
    element.addEventListener("touchcancel", reset)
    return () => {
      reset()
      element.removeEventListener("touchstart", touchStart)
      element.removeEventListener("touchmove", touchMove)
      element.removeEventListener("touchend", touchEnd)
      element.removeEventListener("touchcancel", reset)
    }
  }, [anchor])
  return (
    <div
      ref={anchor}
      data-comment-hold=""
      className={cn(
        "select-text",
        !disabled && "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
        className
      )}
      onContextMenu={(event) => {
        if (disabled || !event.currentTarget.contains(event.target as Node) || isInteractive(event.target)) return
        event.preventDefault()
        onHold()
      }}
      onClickCapture={(event) => {
        if (
          !suppressClick.current ||
          event.detail === 0 ||
          !event.currentTarget.contains(event.target as Node) ||
          isInteractive(event.target)
        )
          return
        suppressClick.current = false
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {children}
    </div>
  )
}
