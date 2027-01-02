import { type ReactNode, useEffect, useRef } from "react"
import { atScrollTop } from "@/shared/ui/scroll-top"
import { cn } from "@/shared/utils"

/** Keeps a list's controls outside its moving content, but preserves normal page scrolling. */
export function ListToolbar({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const toolbar = ref.current
    if (!toolbar) return
    let start: { x: number; y: number; id: number } | undefined
    let suppress = false

    function cancel() {
      start = undefined
      suppress = false
    }
    function touchStart(event: TouchEvent) {
      cancel()
      if (!toolbar || event.touches.length !== 1 || !atScrollTop(toolbar)) return
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable=true]"))
        return
      const touch = event.touches[0]
      if (touch.clientX <= 24 || touch.clientX >= window.innerWidth - 24) return
      start = { x: touch.clientX, y: touch.clientY, id: touch.identifier }
    }
    function touchMove(event: TouchEvent) {
      if (!start) return
      const touch = event.touches[0]
      if (!toolbar || event.touches.length !== 1 || touch.identifier !== start.id || !event.cancelable) {
        cancel()
        return
      }
      if (!suppress) {
        const dx = Math.abs(touch.clientX - start.x)
        const dy = touch.clientY - start.y
        if (Math.max(dx, Math.abs(dy)) < 8) return
        // WebKit can rubber-band even inside a contained scroll pane. Do not start a refresh from the toolbar.
        if (dy <= dx || !atScrollTop(toolbar)) {
          cancel()
          return
        }
        suppress = true
      }
      event.preventDefault()
    }

    toolbar.addEventListener("touchstart", touchStart, { passive: true })
    toolbar.addEventListener("touchmove", touchMove, { passive: false })
    toolbar.addEventListener("touchend", cancel)
    toolbar.addEventListener("touchcancel", cancel)
    return () => {
      toolbar.removeEventListener("touchstart", touchStart)
      toolbar.removeEventListener("touchmove", touchMove)
      toolbar.removeEventListener("touchend", cancel)
      toolbar.removeEventListener("touchcancel", cancel)
    }
  }, [])

  return (
    <div
      ref={ref}
      data-list-toolbar=""
      className={cn(
        "flex flex-col gap-6 max-md:sticky max-md:top-0 max-md:z-10 max-md:bg-background max-md:pt-8 max-md:-mb-3 max-md:pb-3 max-md:-mx-4 max-md:px-4 sm:max-md:-mx-6 sm:max-md:px-6",
        className
      )}
    >
      {children}
    </div>
  )
}
