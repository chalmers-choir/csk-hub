import { describe, expect, test } from "bun:test"
import { shareUnchanged } from "./share-unchanged"

const post = (id: string, title = "Notice") => ({
  id,
  title,
  publishedAt: new Date("2026-09-01T10:00:00Z"),
  editedAt: null,
  targets: [{ group: "Kören" }]
})

describe("what a refresh keeps from the cached data", () => {
  test("all of it when nothing changed, dates included", () => {
    const cached = { pages: [{ items: [post("a"), post("b")] }] }
    expect(shareUnchanged(cached, { pages: [{ items: [post("a"), post("b")] }] })).toBe(cached)
  })

  test("the other rows when one changed", () => {
    const cached = [post("a"), post("b")]
    const next = [post("a"), post("b", "Changed")]
    const shared = shareUnchanged(cached, next) as typeof next
    expect(shared).toEqual(next)
    expect(shared[0]).toBe(cached[0] as (typeof next)[number])
    expect(shared[1]?.targets).toBe(cached[1]?.targets as (typeof next)[number]["targets"])
  })

  test("nothing that was moved, added or removed", () => {
    const earlier = { at: new Date(1) }
    expect(shareUnchanged(earlier, { at: new Date(2) })).toEqual({ at: new Date(2) })
    expect(shareUnchanged([post("a"), post("b")], [post("a")])).toEqual([post("a")])
    expect(shareUnchanged({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 })
    expect(shareUnchanged({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined })
    expect(shareUnchanged(undefined, [1])).toEqual([1])
  })
})
