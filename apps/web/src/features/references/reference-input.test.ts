import { expect, test } from "bun:test"
import { matchesReference, referenceHref, referenceInput } from "./reference-input"

test("reference input finds the current trigger at the caret, including multi-word names and searches", () => {
  expect(referenceInput("Hi @Ada Lovelace")).toEqual({ kind: "members", query: "Ada Lovelace", length: 13 })
  expect(referenceInput("See /events/Autumn concert")).toEqual({ kind: "events", query: "Autumn concert", length: 22 })
  expect(referenceInput("/events/ /posts/Monthly update")).toEqual({
    kind: "posts",
    query: "Monthly update",
    length: 21
  })
  expect(referenceInput("ada@example.com")).toBeUndefined()
  expect(referenceInput("See https://example.com/events/")).toBeUndefined()
  const id = crypto.randomUUID()
  expect(referenceInput(referenceHref("events", id))).toBeUndefined()
  expect(referenceHref("posts", id)).toBe(`/news/${id}`)
})

test("reference search matches name fragments and displayed or ISO dates", () => {
  expect(matchesReference("ADA lovelace", "Ada Lovelace")).toBe(true)
  expect(matchesReference("autumn 2027-09-01", "Autumn concert", "1 Sept 2027", "2027-09-01")).toBe(true)
  expect(matchesReference("winter", "Autumn concert")).toBe(false)
})
