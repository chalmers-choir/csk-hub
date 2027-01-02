import { expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { InfiniteListEnd } from "./InfiniteListEnd"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A list on a phone scrolls in a pane, and on a wide screen with the window. */
async function openList(layout: "phone" | "wide") {
  const pane = document.body.appendChild(document.createElement("div"))
  const root = createRoot(pane)
  const fetchNextPage = mock(() => Promise.resolve())
  const turnTo = (next: "phone" | "wide") => {
    pane.style.overflowY = next === "phone" ? "auto" : ""
    pane.style.display = next === "phone" ? "block" : "contents"
  }
  turnTo(layout)

  let distance = 5_000
  const rect = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function () {
    return this === pane ? new DOMRect(0, 0, 390, 800) : new DOMRect(0, distance, 390, 40)
  }
  await act(async () =>
    root.render(
      <InfiniteListEnd
        hasNextPage
        isFetching={false}
        isFetchingNextPage={false}
        isFetchNextPageError={false}
        fetchNextPage={fetchNextPage}
      />
    )
  )
  return {
    fetchNextPage,
    turnTo(next: "phone" | "wide") {
      turnTo(next)
      window.dispatchEvent(new Event("resize"))
    },
    scrollToEnd(scroller: "pane" | "window") {
      distance = 100
      ;(scroller === "pane" ? pane : window).dispatchEvent(new Event("scroll"))
    },
    async close() {
      await act(async () => root.unmount())
      pane.remove()
      Element.prototype.getBoundingClientRect = rect
    }
  }
}

test.each([
  ["phone", "wide", "window"],
  ["wide", "phone", "pane"]
] as const)("a list opened on a %s screen loads more after turning to %s", async (before, after, scroller) => {
  const list = await openList(before)
  list.turnTo(after)
  expect(list.fetchNextPage).not.toHaveBeenCalled()

  list.scrollToEnd(scroller)
  expect(list.fetchNextPage).toHaveBeenCalledTimes(1)
  await list.close()
})
