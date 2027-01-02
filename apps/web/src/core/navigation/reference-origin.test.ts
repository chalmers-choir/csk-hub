import { expect, test } from "bun:test"
import { breadcrumbOrigin, referenceOrigin } from "./reference-origin"

test("reference navigation preserves conversation, search and hash without storing a title", () => {
  const source = "/messages/111?query=choir#last"
  const state = referenceOrigin({ href: source, state: { __TSR_index: 2 } })
  expect(state).toEqual({ referenceOrigin: { href: source, index: 2 } })
  for (const pathname of ["/events/222", "/news/333", "/members/444"]) {
    expect(breadcrumbOrigin({ pathname, state: { ...state, __TSR_index: 3 } })).toEqual({
      href: source,
      label: "messages",
      canGoBack: true
    })
  }
})

test("only the immediately preceding entry uses history back; direct and repeated links stay safe", () => {
  const source = "/news/123?search=safe"
  const state = referenceOrigin({ href: source, state: { __TSR_index: 5 } })
  expect(breadcrumbOrigin({ pathname: "/events/456", state: { ...state, __TSR_index: 8 } })?.canGoBack).toBe(false)
  expect(breadcrumbOrigin({ pathname: "/news/123", state: { ...state, __TSR_index: 6 } })).toBeUndefined()
  expect(breadcrumbOrigin({ pathname: "/events/456", state: { __TSR_index: 0 } })).toBeUndefined()
  for (const href of ["//evil.test", "https://evil.test", "/login", "/news/..//evil.test", "/\\evil.test"]) {
    expect(referenceOrigin({ href, state: { __TSR_index: 0 } })).toEqual({})
    expect(
      breadcrumbOrigin({ pathname: "/events/456", state: { referenceOrigin: { href, index: 0 }, __TSR_index: 1 } })
    ).toBeUndefined()
  }
})
