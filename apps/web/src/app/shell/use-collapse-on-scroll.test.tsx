import { afterEach, expect, test } from "bun:test"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { useCollapseOnScroll } from "./use-collapse-on-scroll"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const pane = document.body.appendChild(document.createElement("div"))
const root = createRoot(document.body.appendChild(document.createElement("div")))
let collapsed: boolean

function Bar() {
  collapsed = useCollapseOnScroll("/news")[0]
  return null
}

const scrollTo = (y: number) =>
  act(async () => {
    pane.scrollTop = y
    pane.dispatchEvent(new Event("scroll"))
  })

afterEach(() => act(async () => root.unmount()))

test("the navigation follows a scroll, but not an unsteady finger", async () => {
  await act(async () => root.render(<Bar />))
  await scrollTo(200)
  expect(collapsed).toBe(true)
  await scrollTo(196)
  await scrollTo(201)
  expect(collapsed).toBe(true)

  // Slow scrolling adds up.
  await scrollTo(195)
  await scrollTo(190)
  expect(collapsed).toBe(false)

  await scrollTo(300)
  expect(collapsed).toBe(true)
  await scrollTo(0)
  expect(collapsed).toBe(false)
})
