import { RefreshCw } from "lucide-react"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { Button } from "./base/button"
import { Spinner } from "./base/spinner"
import { toast } from "./base/toast"
import { useUiLabels } from "./UiLabelsProvider"
import { atScrollBottom, atScrollTop } from "./scroll-top"
import { elasticDistance } from "./elastic-distance"

const THRESHOLD = 64
const REFRESH_DISTANCE = 52
const EDGE = 24
const SLOP = 8

type Phase = "idle" | "pulling" | "armed" | "refreshing" | "bouncing"

/** Only the list moves, not the controls preceding it. Mouse and normal scroll gestures remain native. */
export function PullToRefresh({
  children,
  onRefresh,
  disabled = false
}: {
  children: ReactNode
  onRefresh: () => Promise<unknown>
  disabled?: boolean
}) {
  const labels = useUiLabels()
  const ref = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLDivElement>(null)
  const arrow = useRef<SVGSVGElement>(null)
  const running = useRef(false)
  const [phase, setPhase] = useState<Phase>("idle")

  function paintPull(distance: number) {
    if (content.current) content.current.style.transform = distance ? `translate3d(0, ${distance}px, 0)` : ""
    if (indicator.current) indicator.current.style.transform = `translate3d(0, ${Math.max(0, distance / 2 - 18)}px, 0)`
    if (arrow.current)
      arrow.current.style.transform = `rotate(${Math.min(1, Math.max(0, distance) / THRESHOLD) * 180}deg)`
  }

  async function refresh() {
    const element = ref.current
    if (!element || running.current || disabled) return
    running.current = true
    setPhase("refreshing")
    paintPull(REFRESH_DISTANCE)
    try {
      if (!navigator.onLine) throw new Error("Offline")
      // Give the indicator a perceptible lifetime even when the cached network response is very fast.
      await Promise.all([onRefresh(), new Promise((resolve) => setTimeout(resolve, 250))])
    } catch {
      if (ref.current === element) toast.add({ type: "error", title: labels.refreshFailed })
    } finally {
      running.current = false
      paintPull(0)
      if (ref.current === element) setPhase("idle")
    }
  }

  const canPull = useEffectEvent(() => !disabled && !running.current)
  const refreshFromTouch = useEffectEvent(() => void refresh())
  const paint = useEffectEvent(paintPull)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    let start: { x: number; y: number; id: number; top: boolean; bottom: boolean } | null = null
    let direction = 0
    let distance = 0
    let dragPhase: Phase = "idle"
    let frame = 0

    function stopMove() {
      element?.removeEventListener("touchmove", touchMove)
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    }

    function reset() {
      start = null
      direction = 0
      distance = 0
      stopMove()
      content.current?.removeAttribute("data-dragging")
      if (!running.current && dragPhase !== "idle") {
        paint(0)
        setPhase("idle")
      }
      dragPhase = "idle"
    }

    function touchStart(event: TouchEvent) {
      reset()
      if (!canPull() || event.touches.length !== 1 || !element) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
        return
      const touch = event.touches[0]
      // Keep the browser's left/right edge navigation gestures untouched.
      if (touch.clientX <= EDGE || touch.clientX >= window.innerWidth - EDGE) return
      const top = atScrollTop(element)
      const bottom = atScrollBottom(element)
      if (!top && !bottom) return
      start = { x: touch.clientX, y: touch.clientY, id: touch.identifier, top, bottom }
      // Do not install a blocking touchmove listener for ordinary scrolling away from either edge.
      element.addEventListener("touchmove", touchMove, { passive: false })
    }

    function touchMove(event: TouchEvent) {
      if (!start) return
      const touch = event.touches[0]
      if (event.touches.length !== 1 || touch.identifier !== start.id || !event.cancelable || !canPull()) {
        reset()
        return
      }
      const dx = Math.abs(touch.clientX - start.x)
      const dy = touch.clientY - start.y
      if (!direction) {
        if (Math.max(dx, Math.abs(dy)) < SLOP) return
        if (
          Math.abs(dy) <= dx ||
          !element ||
          (dy > 0 ? !start.top || !atScrollTop(element) : !start.bottom || !atScrollBottom(element))
        ) {
          reset()
          return
        }
        direction = Math.sign(dy)
        content.current?.setAttribute("data-dragging", "")
      }
      event.preventDefault()
      distance = direction * elasticDistance(Math.max(0, direction * dy))
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          // Transform the two composited elements directly; never invalidate inherited list styles.
          paint(distance)
          const next = direction < 0 ? "bouncing" : distance >= THRESHOLD ? "armed" : "pulling"
          if (dragPhase !== next) {
            dragPhase = next
            setPhase(next)
          }
        })
    }

    function touchEnd() {
      const shouldRefresh = direction > 0 && distance >= THRESHOLD && canPull()
      reset()
      if (shouldRefresh) refreshFromTouch()
    }

    element.addEventListener("touchstart", touchStart, { passive: true })
    element.addEventListener("touchend", touchEnd)
    element.addEventListener("touchcancel", reset)
    return () => {
      element.removeEventListener("touchstart", touchStart)
      stopMove()
      element.removeEventListener("touchend", touchEnd)
      element.removeEventListener("touchcancel", reset)
    }
  }, [])

  return (
    <div ref={ref} className="relative min-h-32" data-pull-to-refresh={phase}>
      <Button
        type="button"
        variant="outline"
        className="sr-only focus-visible:not-sr-only focus-visible:mb-2"
        disabled={disabled || phase === "refreshing"}
        onClick={() => void refresh()}
      >
        {labels.refresh}
      </Button>
      <div
        className="pointer-events-none absolute inset-x-0 top-0 flex justify-center"
        aria-hidden="true"
        style={{ opacity: phase === "idle" || phase === "bouncing" ? 0 : 1 }}
      >
        <div
          ref={indicator}
          className="flex size-9 items-center justify-center rounded-full border bg-background text-primary shadow-sm"
        >
          {phase === "refreshing" ? (
            <Spinner className="size-5 motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <RefreshCw ref={arrow} className="size-5" aria-hidden="true" />
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        {phase === "refreshing" ? labels.refreshing : phase === "armed" ? labels.releaseToRefresh : ""}
      </span>
      <div
        ref={content}
        className="flex flex-col gap-6 motion-safe:transition-transform motion-safe:duration-200 data-[dragging]:transition-none data-[dragging]:will-change-transform"
        data-pull-content=""
      >
        {children}
      </div>
    </div>
  )
}
