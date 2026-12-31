import { useEffect, useRef } from "react"
import { useUiLabels } from "@/shared/ui/UiLabelsProvider"
import { Button } from "@/shared/ui/base/button"

const LOAD_AHEAD = 300

function scrollRoot(element: HTMLElement) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent === document.body || parent === document.documentElement) break
    const style = getComputedStyle(parent)
    if (style.display !== "contents" && /^(auto|scroll)$/.test(style.overflowY)) return parent
  }
  return null
}

export function InfiniteListEnd({
  hasNextPage,
  isFetching,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage
}: {
  hasNextPage: boolean
  isFetching: boolean
  isFetchingNextPage: boolean
  isFetchNextPageError: boolean
  fetchNextPage: (options: { cancelRefetch: boolean }) => Promise<unknown>
}) {
  const labels = useUiLabels()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element || !hasNextPage || isFetching || isFetchNextPageError) return
    let requested = false
    const load = () => {
      if (requested) return
      requested = true
      void fetchNextPage({ cancelRefetch: false })
    }

    // The phone app scrolls an inner pane; WebKit does not reliably support observer scrollMargin.
    const root = scrollRoot(element)
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              if (entry.isIntersecting) load()
            },
            { root, rootMargin: `0px 0px ${LOAD_AHEAD}px 0px` }
          )
    observer?.observe(element)

    // Capture real scroll events too, including the separate mobile pane.
    const nearEnd = () => {
      const bounds = scrollRoot(element)?.getBoundingClientRect()
      const bottom = bounds?.bottom ?? window.innerHeight
      if (element.getBoundingClientRect().top <= bottom + LOAD_AHEAD) load()
    }
    window.addEventListener("scroll", nearEnd, { capture: true, passive: true })
    window.addEventListener("resize", nearEnd)
    nearEnd()
    return () => {
      observer?.disconnect()
      window.removeEventListener("scroll", nearEnd, true)
      window.removeEventListener("resize", nearEnd)
    }
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError])

  if (!hasNextPage) return null
  return (
    <div ref={ref} className="flex justify-center py-2" role="status">
      {isFetchingNextPage ? (
        <span className="text-sm text-muted-foreground">{labels.loadingMore}</span>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={isFetching}
          onClick={() => void fetchNextPage({ cancelRefetch: false })}
        >
          {isFetchNextPageError ? labels.retryLoadMore : labels.loadMore}
        </Button>
      )}
    </div>
  )
}
