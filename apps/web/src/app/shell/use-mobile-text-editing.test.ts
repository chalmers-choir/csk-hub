import { expect, test } from "bun:test"
import { revealDelta } from "./use-mobile-text-editing"

test.each([
  [{ top: 160, bottom: 180 }, 0],
  [{ top: 340, bottom: 360 }, 72],
  [{ top: 50, bottom: 60 }, -62],
  [{ top: 150, bottom: 450 }, 0],
  [{ top: 330, bottom: 700 }, 218]
] as const)("keeps a caret inside the unobscured area: %j", (rect, delta) => {
  expect(revealDelta(rect, 100, 300)).toBe(delta)
})
