import { expect, test } from "bun:test"
import { optimisticReaction } from "./optimistic-reaction"

const saved = [
  { emoji: "🌭" as const, count: 2, mine: true },
  { emoji: "🍕" as const, count: 1, mine: false }
]

test("a new choice replaces the reader's own reaction and leaves the others", () => {
  expect(optimisticReaction(saved, "🍕")).toEqual([
    { emoji: "🌭", count: 1, mine: false },
    { emoji: "🍕", count: 2, mine: true }
  ])
})

test("choosing the saved reaction again changes nothing", () => {
  expect(optimisticReaction(saved, "🌭")).toEqual(saved)
})

test("removing the only reaction of a kind removes it from the list", () => {
  expect(optimisticReaction([{ emoji: "❤️", count: 1, mine: true }], null)).toEqual([])
})

test("keeps other emoji outside the quick choices and adds an unrestricted choice", () => {
  expect(
    optimisticReaction(
      [
        { emoji: "🌭", count: 1, mine: true },
        { emoji: "🇸🇪", count: 2, mine: false }
      ],
      "🦖"
    )
  ).toEqual([
    { emoji: "🇸🇪", count: 2, mine: false },
    { emoji: "🦖", count: 1, mine: true }
  ])
})
