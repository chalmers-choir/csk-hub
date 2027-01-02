import { expect, test } from "bun:test"
import { isReaction, QUICK_REACTIONS } from "./reactions"

test("quick choices and other single Unicode emoji are valid", () => {
  for (const emoji of [...QUICK_REACTIONS, "👍", "😂", "🇸🇪", "👩🏽‍🎤", "1️⃣", "👨‍👩‍👧‍👦", "👍🏻"]) {
    expect(isReaction(emoji)).toBe(true)
  }
})

test("text, multiple emoji and surrounding whitespace are not reactions", () => {
  for (const value of ["", "hello", "1", "👍👍", "👍\n", " 🫨", "🫨 ", "👍a"]) {
    expect(isReaction(value)).toBe(false)
  }
})
