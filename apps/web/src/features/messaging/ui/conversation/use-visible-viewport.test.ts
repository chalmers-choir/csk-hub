import { expect, test } from "bun:test"
import { clampViewport } from "./use-visible-viewport"

test.each([
  ["pulling down", -48, 844, 0, 844],
  ["pushing up", 48, 844, 0, 844],
  ["partial keyboard pan", 150, 520, 150, 520],
  ["full keyboard pan", 324, 520, 324, 520],
  ["overscroll above the keyboard", 440, 520, 324, 520],
  ["visual viewport taller than the layout", 0, 900, 0, 844]
] as const)("clamps the visible viewport: %s", (_, offsetTop, height, expectedTop, expectedHeight) => {
  expect(clampViewport({ offsetTop, height }, 844)).toEqual({ top: expectedTop, height: expectedHeight })
})
