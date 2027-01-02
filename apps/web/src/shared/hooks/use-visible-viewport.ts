import { type RefObject, useEffect } from "react"

/**
 * Publishes the part of the screen the on-screen keyboard leaves visible as `--viewport-top` and `--viewport-height` on
 * `element`. Safari before 27.3 ignores `interactive-widget` in `index.html`: it doesn't shrink the page for the keyboard
 * but pans it up, which would carry a screen's floating top bar off the top.
 */
export function useVisibleViewport(element: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const viewport = window.visualViewport
    const target = element.current
    if (!enabled || !viewport || !target) return
    const update = () => {
      // Fixed elements use the layout viewport. On iOS innerHeight can already exclude
      // the keyboard, which would subtract its height twice and lose the keyboard pan.
      const { top, height } = clampViewport(viewport, document.documentElement.clientHeight)
      target.style.setProperty("--viewport-top", `${top}px`)
      target.style.setProperty("--viewport-height", `${height}px`)
    }
    update()
    window.addEventListener("resize", update)
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      window.removeEventListener("resize", update)
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
      target.style.removeProperty("--viewport-top")
      target.style.removeProperty("--viewport-height")
    }
  }, [element, enabled])
}

export function clampViewport(viewport: Pick<VisualViewport, "height" | "offsetTop">, layoutHeight: number) {
  const height = Math.min(viewport.height, layoutHeight)
  const top = Math.max(0, Math.min(viewport.offsetTop, layoutHeight - height))
  return { top, height }
}
