import { expect, test } from "bun:test"
import { createMemoryHistory, createRootRoute, createRouter, type ParsedLocation } from "@tanstack/react-router"
import { registerDom } from "@test/dom"
import { breadcrumbOrigin, referenceOrigin } from "@/core/navigation/reference-origin"
import {
  detailBackOrigin,
  movePages,
  pageDirection,
  returnToReference,
  revealPage,
  showPageSkeleton
} from "./page-movement"

registerDom()

test("opening a page below the one on screen moves forward, and returning moves back", () => {
  expect(pageDirection("/news", "/news/post-1")).toBe("forward")
  expect(pageDirection("/news/post-1", "/news")).toBe("back")
  expect(pageDirection("/events/event-1", "/events/event-1/edit")).toBe("forward")
})

test("Home lies above every page inside a section", () => {
  expect(pageDirection("/", "/news/post-1")).toBe("forward")
  expect(pageDirection("/news/post-1", "/")).toBe("back")
})

test("member History is below both the own profile and the member directory profile", () => {
  expect(pageDirection("/me", "/me/history")).toBe("forward")
  expect(pageDirection("/me", "/members/member-1/history")).toBeNull()
  expect(pageDirection("/me/history", "/me")).toBe("back")
  expect(pageDirection("/members/member-1", "/members/member-1/history")).toBe("forward")
  expect(pageDirection("/members/member-1/history", "/members/member-1")).toBe("back")
})

test("pages side by side don't move", () => {
  expect(pageDirection("/news", "/events")).toBeNull()
  expect(pageDirection("/", "/news")).toBeNull()
  expect(pageDirection("/news", "/")).toBeNull()
  expect(pageDirection("/news/post-1", "/news/post-2")).toBeNull()
  expect(pageDirection("/news/post-1", "/events")).toBeNull()
  expect(pageDirection("/members", "/members")).toBeNull()
})

test("history traversals suppress both page transitions and the reveal animation, not the next app link", () => {
  const history = createMemoryHistory({ initialEntries: ["/news"] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const css = window.CSS
  Object.defineProperty(window, "CSS", { configurable: true, value: { ...css, supports: () => true } })
  const stop = movePages(router)
  Object.defineProperty(window, "CSS", { configurable: true, value: css })
  try {
    const options = router.options.defaultViewTransition
    if (!options || typeof options !== "object" || typeof options.types !== "function")
      throw new Error("No page movement")
    const types = options.types
    function transition(fromLocation: ParsedLocation) {
      router.updateLatestLocation()
      const toLocation = router.latestLocation
      return types({ fromLocation, toLocation, pathChanged: true, hrefChanged: true, hashChanged: false })
    }
    const home = router.latestLocation
    history.push("/news/post-1")
    expect(transition(home)).toEqual(["forward"])
    const post = router.latestLocation
    expect(revealPage(router, post.state.__TSR_key)).toBe(true)
    history.back()
    expect(transition(post)).toBe(false)
    expect(revealPage(router, router.latestLocation.state.__TSR_key)).toBe(false)
    history.forward()
    expect(transition(home)).toBe(false)
    expect(revealPage(router, router.latestLocation.state.__TSR_key)).toBe(false)
    history.push("/news")
    expect(transition(post)).toEqual(["back"])
    expect(revealPage(router, router.latestLocation.state.__TSR_key)).toBe(true)
  } finally {
    stop()
  }
})

test("browsers without typed transitions still suppress reveals on history traversal", () => {
  const history = createMemoryHistory({ initialEntries: ["/news", "/news/post-1"] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const css = window.CSS
  Object.defineProperty(window, "CSS", { configurable: true, value: { ...css, supports: () => false } })
  const stop = movePages(router)
  Object.defineProperty(window, "CSS", { configurable: true, value: css })
  try {
    expect(router.options.defaultViewTransition).toBe(false)
    history.back()
    expect(revealPage(router, history.location.state.__TSR_key)).toBe(false)
    history.push("/news/post-1")
    expect(revealPage(router, history.location.state.__TSR_key)).toBe(true)
  } finally {
    stop()
  }
})

test("internal references animate on entry and breadcrumb return, but native traversal does not", () => {
  const history = createMemoryHistory({ initialEntries: ["/messages/conversation-1"] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const css = window.CSS
  Object.defineProperty(window, "CSS", { configurable: true, value: { ...css, supports: () => true } })
  const stop = movePages(router)
  Object.defineProperty(window, "CSS", { configurable: true, value: css })
  try {
    const options = router.options.defaultViewTransition
    if (!options || typeof options !== "object" || typeof options.types !== "function")
      throw new Error("No page movement")
    const types = options.types
    function transition(fromLocation: ParsedLocation) {
      router.updateLatestLocation()
      return types({
        fromLocation,
        toLocation: router.latestLocation,
        pathChanged: true,
        hrefChanged: true,
        hashChanged: false
      })
    }
    const chat = router.latestLocation
    history.push("/news/post-1", referenceOrigin(chat))
    expect(transition(chat)).toEqual(["reference"])
    const post = router.latestLocation
    history.push("/news/post-2", referenceOrigin(post))
    expect(transition(post)).toEqual(["reference"])
    const sibling = router.latestLocation
    const origin = breadcrumbOrigin(sibling)
    if (!origin) throw new Error("No breadcrumb origin")
    returnToReference(router, origin)
    expect(transition(sibling)).toEqual(["reference-back"])
    expect(revealPage(router, router.latestLocation.state.__TSR_key)).toBe(false)
    expect(transition(sibling)).toBe(false)
    history.forward()
    expect(transition(post)).toBe(false)
    // A subsequent native back to the very same entry still has no Hub animation.
    history.back()
    expect(transition(sibling)).toBe(false)
    history.forward()
    expect(transition(post)).toBe(false)
    history.push("/events")
    expect(transition(sibling)).toBe(false)
    const events = router.latestLocation
    history.push("/members/member-1", referenceOrigin(events))
    expect(transition(events)).toEqual(["reference"])
  } finally {
    stop()
  }
})

test("a visible page skeleton consumes that navigation, and a later app link can still reveal", () => {
  const history = createMemoryHistory({ initialEntries: ["/news"] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const css = window.CSS
  Object.defineProperty(window, "CSS", { configurable: true, value: { ...css, supports: () => true } })
  const stop = movePages(router)
  Object.defineProperty(window, "CSS", { configurable: true, value: css })
  try {
    const options = router.options.defaultViewTransition
    if (!options || typeof options !== "object" || typeof options.types !== "function")
      throw new Error("No page movement")
    const types = options.types
    const fromLocation = router.latestLocation
    history.push("/news/post-1")
    router.updateLatestLocation()
    const toLocation = router.latestLocation
    const key = toLocation.state.__TSR_key
    expect(showPageSkeleton(router, key)).toBe("forward")
    expect(showPageSkeleton(router, key)).toBeUndefined()
    expect(revealPage(router, key)).toBe(false)
    expect(types({ fromLocation, toLocation, pathChanged: true, hrefChanged: true, hashChanged: false })).toBe(false)
    history.push("/news/post-2", referenceOrigin(toLocation))
    router.updateLatestLocation()
    const next = router.latestLocation
    expect(showPageSkeleton(router, key)).toBeUndefined()
    expect(revealPage(router, next.state.__TSR_key)).toBe(true)
    expect(
      types({ fromLocation: toLocation, toLocation: next, pathChanged: true, hrefChanged: true, hashChanged: false })
    ).toEqual(["reference"])
    // The native transition is already animating the Suspense fallback: don't animate it a second time.
    expect(showPageSkeleton(router, next.state.__TSR_key)).toBeUndefined()
    expect(revealPage(router, next.state.__TSR_key)).toBe(false)
    history.back()
    router.updateLatestLocation()
    expect(showPageSkeleton(router, router.latestLocation.state.__TSR_key)).toBeUndefined()
    expect(revealPage(router, router.latestLocation.state.__TSR_key)).toBe(false)
  } finally {
    stop()
  }
})

test("fullscreen detail remembers the exact filtered list entry, but not a direct deep link", () => {
  const id = "12c0b405-6760-4ce0-9eef-b35f51281687"
  const history = createMemoryHistory({ initialEntries: ["/news?query=summer"] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const stop = movePages(router)
  try {
    history.push(`/news/${id}`)
    router.updateLatestLocation()
    expect(detailBackOrigin(router, router.latestLocation)).toMatchObject({
      href: "/news?query=summer",
      label: "news",
      canGoBack: true
    })
    history.back()
    router.updateLatestLocation()
    expect(detailBackOrigin(router, router.latestLocation)).toBeUndefined()
    history.forward()
    router.updateLatestLocation()
    expect(detailBackOrigin(router, router.latestLocation)?.href).toBe("/news?query=summer")
    history.replace(`/news/${id}`)
    router.updateLatestLocation()
    expect(detailBackOrigin(router, router.latestLocation)).toBeUndefined()
  } finally {
    stop()
  }
})
