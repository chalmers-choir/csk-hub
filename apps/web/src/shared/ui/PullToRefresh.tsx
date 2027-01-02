import { RefreshCw } from "lucide-react"
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { Button } from "./base/button"
import { Spinner } from "./base/spinner"
import { toast } from "./base/toast"
import { useUiLabels } from "./UiLabelsProvider"
import { atScrollTop } from "./scroll-top"
import { listenToEdgePull } from "./edge-pull"

const THRESHOLD = 64
const REFRESH_DISTANCE = 52
const REFRESH_TIMEOUT = 15_000

type Phase = "idle" | "pulling" | "armed" | "refreshing" | "bouncing"

function pullPhase(distance: number): Phase {
  if (distance < 0) return "bouncing"
  return distance >= THRESHOLD ? "armed" : "pulling"
}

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
    const pane = element.closest<HTMLElement>(".page-scroller")
    const stopListening = listenToEdgePull(element, {
      canPull: () => canPull(),
      onStart() {
        content.current?.setAttribute("data-dragging", "")
        pane?.style.setProperty("overflow-anchor", "none")
      },
      onPull(distance) {
        // Transform the two composited elements directly; never invalidate inherited list styles.
        paint(distance)
        setPhase(pullPhase(distance))
      },
      onEnd(distance) {
        content.current?.removeAttribute("data-dragging")
        // The refresh button can start a refresh during a pull, which then owns the position.
        if (running.current) return
        paint(0)
        setPhase("idle")
        pane?.style.removeProperty("overflow-anchor")
        if (distance >= THRESHOLD) refreshFromTouch()
      }
    })
    return () => {
      stopListening()
      pane?.style.removeProperty("overflow-anchor")
    }
  }, [])

  const announcements: Partial<Record<Phase, string>> = {
    refreshing: labels.refreshing,
    armed: labels.releaseToRefresh
  }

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
        {announcements[phase]}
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
