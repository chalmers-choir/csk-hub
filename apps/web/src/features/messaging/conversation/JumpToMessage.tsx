import { useEffect } from "react"
import { useMessageScroller } from "@/shared/ui/base/message-scroller"
import type { Conversation } from "../queries"
import type { OlderPages } from "./use-load-older-near-top"

/** Keeps the Message clear of the top bar that floats over the timeline on phones. */
const TOP_MARGIN = 72

export const messageElementId = (sequence: number) => `message-${sequence}`

/** Shows and focuses the Message with this sequence, loading older pages until it is there. */
export function JumpToMessage({
  sequence,
  messages,
  older,
  onDone
}: {
  sequence: number | undefined
  messages: Conversation["messages"]
  older: OlderPages
  onDone: () => void
}) {
  const { scrollToMessage } = useMessageScroller()
  const target = messages.find((item) => item.sequence === sequence)

  useEffect(() => {
    if (sequence === undefined) return
    if (target) {
      // A frame later, so the scroller has first put back the place it kept while older Messages loaded.
      const frame = requestAnimationFrame(() => {
        scrollToMessage(target.id, { align: "nearest", scrollMargin: TOP_MARGIN })
        const element = document.getElementById(messageElementId(sequence))
        if (element) {
          element.dataset.jumpHighlight = ""
          element.focus({ preventScroll: true })
          window.setTimeout(() => delete element.dataset.jumpHighlight, 1000)
        }
        onDone()
      })
      return () => cancelAnimationFrame(frame)
    }
    if (older.isFetching) return
    if (older.hasOlder && !older.failed) void older.loadOlder({ cancelRefetch: false })
    else onDone()
  })
  return null
}
