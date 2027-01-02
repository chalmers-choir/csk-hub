import { useEffect, useRef } from "react"
import { useUiLabels } from "./UiLabelsProvider"
import { Button } from "./base/button"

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

    const watch = () => {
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

      // Real scroll events too, from the window or the separate mobile pane.
      const scroller = root ?? window
      const nearEnd = () => {
        const bottom = root?.getBoundingClientRect().bottom ?? window.innerHeight
        if (element.getBoundingClientRect().top <= bottom + LOAD_AHEAD) load()
      }
      scroller.addEventListener("scroll", nearEnd, { passive: true })
      nearEnd()
      return () => {
        observer?.disconnect()
        scroller.removeEventListener("scroll", nearEnd)
      }
    }

    let stopWatching = watch()
    // Turning a tablet can move the scrolling between the pane and the window.
    const watchAgain = () => {
      stopWatching()
      stopWatching = watch()
    }
    window.addEventListener("resize", watchAgain)
    return () => {
      stopWatching()
      window.removeEventListener("resize", watchAgain)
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
