import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "@/shared/utils"
import { listenToEdgePull } from "./edge-pull"

/** Rubber-band the page content on phones without refreshing any data. */
export function ElasticList({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    return listenToEdgePull(element, {
      canPull: () => matchMedia("(width < 48rem)").matches,
      onPull(distance) {
        element.dataset.elasticList = "pulling"
        element.style.transform = `translate3d(0, ${distance}px, 0)`
      },
      onEnd() {
        element.dataset.elasticList = "idle"
        element.style.removeProperty("transform")
      }
    })
  }, [])

  return (
    <div
      ref={ref}
      data-elastic-list="idle"
      className={cn(
        "flex min-w-0 flex-col gap-6 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out data-[elastic-list=pulling]:transition-none data-[elastic-list=pulling]:will-change-transform",
        className
      )}
    >
      {children}
    </div>
  )
}
