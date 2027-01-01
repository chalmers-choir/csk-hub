import { expect, test } from "bun:test"
import { center, moveCrop } from "./crop"
const source = { width: 400, height: 400 }
test("pinch keeps the off-centre focal point in place", () => {
  const start = [
    { x: 0.125, y: 0.5 },
    { x: 0.375, y: 0.5 }
  ]
  const end = [
    { x: 0, y: 0.5 },
    { x: 0.5, y: 0.5 }
  ]
  expect(moveCrop(source, center, start, end)).toEqual({ zoom: 2, horizontal: 25, vertical: 50 })
})
test("dragging and zooming stop at the photo edges", () => {
  const start = [{ x: 0.5, y: 0.5 }]
  expect(moveCrop(source, { ...center, zoom: 2 }, start, [{ x: 2, y: -1 }])).toEqual({
    zoom: 2,
    horizontal: 0,
    vertical: 100
  })
  expect(moveCrop(source, center, start, [{ x: 1, y: 0 }])).toEqual(center)
})
