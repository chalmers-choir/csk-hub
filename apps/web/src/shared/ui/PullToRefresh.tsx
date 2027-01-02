import { RefreshCw } from "lucide-react"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { Button } from "./base/button"
import { Spinner } from "./base/spinner"
import { toast } from "./base/toast"
import { useUiLabels } from "./UiLabelsProvider"
import { atScrollBottom, atScrollTop, SCROLL_EDGE_TOLERANCE } from "./scroll-top"
import { elasticDistance } from "./elastic-distance"

const THRESHOLD = 64
const REFRESH_DISTANCE = 52
const EDGE = 24
const SLOP = 8
const REFRESH_TIMEOUT = 15_000

type Phase = "idle" | "pulling" | "armed" | "refreshing" | "bouncing"

/** Move the entire page content, including its heading. Mouse and ordinary scroll gestures remain native. */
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
    if (indicator.current) {
      indicator.current.style.transform = `translate3d(0, ${Math.max(0, (distance - 36) / 2)}px, 0) scale(${Math.min(1, Math.max(0, distance / 36))})`
      indicator.current.style.opacity = String(Math.min(1, Math.max(0, (distance - 8) / 28)))
    }
    if (arrow.current)
      arrow.current.style.transform = `rotate(${Math.min(1, Math.max(0, distance) / THRESHOLD) * 180}deg)`
  }

  async function refresh() {
    const element = ref.current
    if (!element || running.current || disabled) return
    const pane = element.closest<HTMLElement>(".page-scroller")
    // A refresh begins at the top. Do not let the changing list anchor the viewport partway down it.
    const pinTop = pane && atScrollTop(element)
    let scrolledAway = false
    const trackScroll = () => {
      if (pane && pane.scrollTop > 16) scrolledAway = true
    }
    if (pinTop) {
      pane.style.overflowAnchor = "none"
      pane.addEventListener("scroll", trackScroll, { passive: true })
    }
    running.current = true
    setPhase("refreshing")
    paintPull(REFRESH_DISTANCE)
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      if (!navigator.onLine) throw new Error("Offline")
      // Give the indicator a perceptible lifetime even when the cached network response is very fast.
      await Promise.race([
        Promise.all([onRefresh(), new Promise((resolve) => setTimeout(resolve, 250))]),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Refresh timed out")), REFRESH_TIMEOUT)
        })
      ])
    } catch {
      if (ref.current === element) toast.add({ type: "error", title: labels.refreshFailed })
    } finally {
      clearTimeout(timer)
      running.current = false
      paintPull(0)
      if (pinTop) {
        pane.removeEventListener("scroll", trackScroll)
        if (ref.current === element) {
          if (!scrolledAway) pane.scrollTop = 0
          pane.style.removeProperty("overflow-anchor")
        }
      }
      if (ref.current === element) setPhase("idle")
    }
  }

  const canPull = useEffectEvent(() => !disabled && !running.current)
  const refreshFromTouch = useEffectEvent(() => void refresh())
  const paint = useEffectEvent(paintPull)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    // The page pane includes the blank gutter/spacer below a short or fully scrolled list.
    const pane = element.closest<HTMLElement>(".page-scroller") ?? element
    let start: { x: number; y: number; id: number; top: boolean; bottom: boolean } | null = null
    let direction = 0
    let distance = 0
    let dragPhase: Phase = "idle"
    let frame = 0
    let listening = false

    function syncMove() {
      // Safari can latch a touch to native scrolling before a listener installed in touchstart
      // is recognized. Keep the listener installed at the edges, but remove it during ordinary scrolling.
      const edge =
        pane.scrollTop <= SCROLL_EDGE_TOLERANCE ||
        pane.scrollHeight - pane.clientHeight - pane.scrollTop <= SCROLL_EDGE_TOLERANCE
      const needed = Boolean(start) || edge
      if (needed === listening) return
      listening = needed
      if (needed) pane.addEventListener("touchmove", touchMove, { passive: false })
      else pane.removeEventListener("touchmove", touchMove)
    }

    function cancelFrame() {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    }

    function reset() {
      start = null
      direction = 0
      distance = 0
      cancelFrame()
      syncMove()
      content.current?.removeAttribute("data-dragging")
      if (!running.current) {
        paint(0)
        if (dragPhase !== "idle") setPhase("idle")
        pane.style.removeProperty("overflow-anchor")
      }
      dragPhase = "idle"
    }

    function touchStart(event: TouchEvent) {
      reset()
      if (!canPull() || event.touches.length !== 1 || !element?.getClientRects().length) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
        return
      const touch = event.touches[0]
      // Keep the browser's left/right edge navigation gestures untouched.
      if (touch.clientX <= EDGE || touch.clientX >= window.innerWidth - EDGE) return
      const top = atScrollTop(element)
      const bottom = atScrollBottom(element)
      if (!top && !bottom) return
      start = { x: touch.clientX, y: touch.clientY, id: touch.identifier, top, bottom }
      syncMove()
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
        pane.style.overflowAnchor = "none"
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

    function touchEnd(event: TouchEvent) {
      if (direction && event.cancelable) event.preventDefault()
      const shouldRefresh = direction > 0 && distance >= THRESHOLD && canPull()
      reset()
      if (shouldRefresh) refreshFromTouch()
    }

    syncMove()
    pane.addEventListener("scroll", syncMove, { passive: true })
    pane.addEventListener("touchstart", touchStart, { passive: true })
    pane.addEventListener("touchend", touchEnd, { passive: false })
    pane.addEventListener("touchcancel", reset)
    return () => {
      pane.removeEventListener("touchstart", touchStart)
      pane.removeEventListener("scroll", syncMove)
      pane.removeEventListener("touchmove", touchMove)
      cancelFrame()
      pane.removeEventListener("touchend", touchEnd)
      pane.removeEventListener("touchcancel", reset)
      pane.style.removeProperty("overflow-anchor")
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
          data-refresh-indicator=""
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
