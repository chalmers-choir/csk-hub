import { afterEach, expect, mock, spyOn, test } from "bun:test"
import { registerDom } from "@test/dom"
import { reselectTab } from "./tab-reselection"

registerDom()

afterEach(() => {
  document.body.replaceChildren()
  mock.restore()
})

function setup({ mobile = true, reduced = false, nested = false } = {}) {
  const pane = document.body.appendChild(document.createElement("div"))
  pane.setAttribute("data-scroll-restoration-id", "page")
  const inbox = pane.appendChild(document.createElement("section"))
  if (nested) inbox.setAttribute("data-page-scroll-target", "")
  spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: query === "(width < 48rem)" ? mobile : query === "(prefers-reduced-motion: reduce)" && reduced,
        media: query
      }) as MediaQueryList
  )
  const paneScroll = spyOn(pane, "scrollTo").mockImplementation(() => {})
  const inboxScroll = spyOn(inbox, "scrollTo").mockImplementation(() => {})
  const windowScroll = spyOn(window, "scrollTo").mockImplementation(() => {})
  return { paneScroll, inboxScroll, windowScroll }
}

function click(options: MouseEventInit = {}) {
  return new MouseEvent("click", { cancelable: true, button: 0, ...options })
}

test("tapping the same overview repeatedly scrolls the mobile pane, not the window or nested inbox", () => {
  const { paneScroll, inboxScroll, windowScroll } = setup({ nested: true })
  for (const pathname of ["/messages", "/messages", "/messages/"]) {
    const event = click()
    expect(reselectTab(event, pathname, "/messages", true)).toBe(true)
    expect(event.defaultPrevented).toBe(true)
  }
  expect(paneScroll).toHaveBeenCalledTimes(3)
  expect(paneScroll).toHaveBeenCalledWith({ top: 0, behavior: "smooth" })
  expect(inboxScroll).not.toHaveBeenCalled()
  expect(windowScroll).not.toHaveBeenCalled()
})

test("desktop ordinary tabs scroll the document and respect reduced motion", () => {
  const { paneScroll, windowScroll } = setup({ mobile: false, reduced: true })
  const event = click()
  expect(reselectTab(event, "/members", "/members", true)).toBe(true)
  expect(windowScroll).toHaveBeenCalledWith({ top: 0, behavior: "instant" })
  expect(paneScroll).not.toHaveBeenCalled()
})

test("desktop Messages scrolls the separate inbox, not the document", () => {
  const { paneScroll, windowScroll, inboxScroll } = setup({ mobile: false, nested: true })
  expect(reselectTab(click(), "/messages", "/messages", true)).toBe(true)
  expect(inboxScroll).toHaveBeenCalledWith({ top: 0, behavior: "smooth" })
  expect(paneScroll).not.toHaveBeenCalled()
  expect(windowScroll).not.toHaveBeenCalled()
})

test("different destinations, active details and cancelled or modified gestures still belong to the router", () => {
  const { paneScroll, windowScroll } = setup()
  for (const [from, to, idle] of [
    ["/members", "/events", true],
    ["/events/event-1", "/events", true],
    ["/me/history", "/me", true],
    ["/events", "/events", false],
    [null, "/events", true]
  ] as const) {
    const event = click()
    expect(reselectTab(event, from, to, idle)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
  }
  for (const options of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }]) {
    const event = click(options)
    expect(reselectTab(event, "/events", "/events", true)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
  }
  const dragClick = click()
  dragClick.preventDefault()
  expect(reselectTab(dragClick, "/events", "/events", true)).toBe(false)
  expect(paneScroll).not.toHaveBeenCalled()
  expect(windowScroll).not.toHaveBeenCalled()
})
