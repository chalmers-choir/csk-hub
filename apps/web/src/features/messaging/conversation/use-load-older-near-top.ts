import { useThrottledCallback } from "@tanstack/react-pacer/throttler"
import { type RefObject, useEffect, useRef } from "react"

export type OlderPages = {
  hasOlder: boolean
  /** Any fetch of the Conversation, including a refetch after a live update. */
  isFetching: boolean
  failed: boolean
  loadOlder: (options: { cancelRefetch: false }) => Promise<unknown>
}

/** What the reader does to scroll: wheel, touch, scrollbar or keys, as opposed to the scroller moving itself. */
const READER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const

/**
 * Loads the next older page while the reader is within a screen of the top of the loaded Messages,
 * so a reader scrolling at an ordinary pace finds them already there. The "Load older messages"
 * button stays for retrying after a failure, and for anyone who prefers it.
 *
 * The infinite query decides when a fetch may start: one at a time (a refetch of the loaded pages
 * included), none once there are no older pages, and none after a failure until the button retries.
 * Nothing loads until the reader scrolls: opening a Conversation scrolls the timeline to its newest
 * Message from near the top, and those scroll events must not count.
 */
export function useLoadOlderNearTop(top: RefObject<HTMLElement | null>, older: OlderPages) {
  const readerScrolled = useRef(false)

  function loadIfNearTop() {
    const viewport = top.current?.closest<HTMLElement>('[data-slot="message-scroller-viewport"]')
    if (!viewport || !readerScrolled.current) return
    if (!older.hasOlder || older.isFetching || older.failed) return
    if (viewport.scrollTop < viewport.clientHeight) void older.loadOlder({ cancelRefetch: false })
  }

  const onScroll = useThrottledCallback(loadIfNearTop, { wait: 100 })

  useEffect(() => {
    const viewport = top.current?.closest<HTMLElement>('[data-slot="message-scroller-viewport"]')
    if (!viewport) return
    const onReaderInput = () => {
      readerScrolled.current = true
    }
    for (const type of READER_INPUT) viewport.addEventListener(type, onReaderInput, { passive: true })
    viewport.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      for (const type of READER_INPUT) viewport.removeEventListener(type, onReaderInput)
      viewport.removeEventListener("scroll", onScroll)
    }
  }, [top, onScroll])

  // A reader who reached the top while a page loaded is still there when it lands, without scrolling again.
  useEffect(() => {
    if (!older.isFetching) loadIfNearTop()
  })
}
