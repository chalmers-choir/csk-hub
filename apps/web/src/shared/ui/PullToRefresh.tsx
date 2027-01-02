import { RefreshCw } from "lucide-react"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { Button } from "./base/button"
import { Spinner } from "./base/spinner"
import { toast } from "./base/toast"
import { useUiLabels } from "./UiLabelsProvider"

const THRESHOLD = 64
const MAX_PULL = 104
const REFRESH_DISTANCE = 52
const EDGE = 24
const SLOP = 8

type Phase = "idle" | "pulling" | "armed" | "refreshing"

function atScrollTop(element: HTMLElement) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.scrollTop > 1) return false
  }
  return window.scrollY <= 1
}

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
  const running = useRef(false)
  const [phase, setPhase] = useState<Phase>("idle")

  async function refresh() {
    const element = ref.current
    if (!element || running.current || disabled) return
    running.current = true
    setPhase("refreshing")
    element.style.setProperty("--pull-distance", `${REFRESH_DISTANCE}px`)
    try {
      if (!navigator.onLine) throw new Error("Offline")
      // Give the indicator a perceptible lifetime even when the cached network response is very fast.
      await Promise.all([onRefresh(), new Promise((resolve) => setTimeout(resolve, 250))])
    } catch {
      if (ref.current === element) toast.add({ type: "error", title: labels.refreshFailed })
    } finally {
      running.current = false
      element.style.removeProperty("--pull-distance")
      if (ref.current === element) setPhase("idle")
    }
  }

  const canPull = useEffectEvent(() => !disabled && !running.current)
  const refreshFromTouch = useEffectEvent(() => void refresh())

  useEffect(() => {
    const element = ref.current
    if (!element) return
    let start: { x: number; y: number; id: number } | null = null
    let claimed = false
    let distance = 0
    let dragPhase: Phase = "idle"

    function reset() {
      start = null
      claimed = false
      distance = 0
      if (!running.current && dragPhase !== "idle") {
        element?.style.removeProperty("--pull-distance")
        element?.style.removeProperty("--pull-rotation")
        setPhase("idle")
      }
      dragPhase = "idle"
    }

    function touchStart(event: TouchEvent) {
      reset()
      if (!canPull() || event.touches.length !== 1 || !element || !atScrollTop(element)) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
        return
      const touch = event.touches[0]
      // Keep the browser's left/right edge navigation gestures untouched.
      if (touch.clientX <= EDGE || touch.clientX >= window.innerWidth - EDGE) return
      start = { x: touch.clientX, y: touch.clientY, id: touch.identifier }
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
      if (!claimed) {
        if (Math.max(dx, Math.abs(dy)) < SLOP) return
        if (dy <= dx || !element || !atScrollTop(element)) {
          reset()
          return
        }
        claimed = true
      }
      event.preventDefault()
      distance = Math.min(MAX_PULL, Math.max(0, dy) * 0.5)
      // The finger changes a compositor transform, not the rendered React list.
      element?.style.setProperty("--pull-distance", `${distance}px`)
      element?.style.setProperty("--pull-rotation", `${Math.min(1, distance / THRESHOLD) * 180}deg`)
      const next = distance >= THRESHOLD ? "armed" : "pulling"
      if (dragPhase !== next) {
        dragPhase = next
        setPhase(next)
      }
    }

    function touchEnd() {
      const shouldRefresh = claimed && distance >= THRESHOLD && canPull()
      reset()
      if (shouldRefresh) refreshFromTouch()
    }

    element.addEventListener("touchstart", touchStart, { passive: true })
    element.addEventListener("touchmove", touchMove, { passive: false })
    element.addEventListener("touchend", touchEnd)
    element.addEventListener("touchcancel", reset)
    return () => {
      element.removeEventListener("touchstart", touchStart)
      element.removeEventListener("touchmove", touchMove)
      element.removeEventListener("touchend", touchEnd)
      element.removeEventListener("touchcancel", reset)
    }
  }, [])

  const dragging = phase === "pulling" || phase === "armed"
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
        style={{ opacity: phase === "idle" ? 0 : 1 }}
      >
        <div
          className="flex size-9 items-center justify-center rounded-full border bg-background text-primary shadow-sm"
          style={{ transform: "translateY(max(0px,calc(var(--pull-distance, 0px) / 2 - 18px)))" }}
        >
          {phase === "refreshing" ? (
            <Spinner className="size-5 motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <RefreshCw
              className="size-5"
              style={{ transform: "rotate(var(--pull-rotation, 0deg))" }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>
      <span role="status" className="sr-only">
        {phase === "refreshing" ? labels.refreshing : phase === "armed" ? labels.releaseToRefresh : ""}
      </span>
      <div
        className="flex flex-col gap-6 motion-safe:transition-[translate] motion-safe:duration-200"
        style={{
          translate: phase === "idle" ? "none" : "0 var(--pull-distance, 0px)",
          transition: dragging ? "none" : undefined
        }}
        data-pull-content=""
      >
        {children}
      </div>
    </div>
  )
}
