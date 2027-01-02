import { expect, test } from "bun:test"
import { flattenCandidates, matchesReference, referenceHref, referenceInput } from "./reference-input"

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

test("incremental candidates preserve calendar order and chronological Post order without duplicates", () => {
  const upcoming = { id: "upcoming", name: "Upcoming", date: "2027-09-01" }
  const past = { id: "past", name: "Past", date: "2027-01-01" }
  const latest = { id: "latest", name: "Latest", date: "2027-10-01" }
  expect(flattenCandidates("events", [{ items: [upcoming, latest] }, { items: [past] }])).toEqual([
    upcoming,
    latest,
    past
  ])
  expect(flattenCandidates("posts", [{ items: [latest, upcoming] }, { items: [past, latest, upcoming] }])).toEqual([
    latest,
    upcoming,
    past
  ])
})
