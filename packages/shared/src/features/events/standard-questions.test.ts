import { expect, test } from "bun:test"
import { splitAnswer, toggledPart } from "./standard-questions"

test("a suggestion is added to what is written, and taken out again", () => {
  expect(toggledPart("", "Vegan")).toBe("Vegan")
  expect(toggledPart("vegan, no kiwi", "Nut allergy")).toBe("vegan, no kiwi, Nut allergy")
  expect(toggledPart("vegan, no kiwi", "Vegan")).toBe("no kiwi")
})

test("an answer about food splits into its parts, with suggestions in the reader's language", () => {
  expect(splitAnswer("food", "vegetarisch, Nötallergi, inget kiwi,", "en")).toEqual([
    "Vegetarian",
    "Nut allergy",
    "inget kiwi"
  ])
  expect(splitAnswer(null, "Helan, Halvan", "en")).toEqual(["Helan, Halvan"])
})
