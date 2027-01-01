export const center = { zoom: 1, horizontal: 50, vertical: 50 }
export type Point = { x: number; y: number }

function gesture([first, second = first]: Point[]) {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    distance: Math.hypot(first.x - second.x, first.y - second.y)
  }
}

// Coordinates are fractions of the preview. Keep the source pixel under the fingers' midpoint.
export function moveCrop(
  source: { width: number; height: number },
  crop: typeof center,
  before: Point[],
  after: Point[]
) {
  const start = gesture(before)
  const end = gesture(after)
  const zoom = Math.max(1, Math.min(4, crop.zoom * (start.distance ? end.distance / start.distance : 1)))
  const size = Math.min(source.width, source.height)
  const oldSide = size / crop.zoom
  const side = size / zoom
  function position(length: number, percent: number, from: number, to: number) {
    if (length === side) return 50
    const offset = ((length - oldSide) * percent) / 100 + from * oldSide - to * side
    return Math.max(0, Math.min(100, (100 * offset) / (length - side)))
  }
  return {
    zoom,
    horizontal: position(source.width, crop.horizontal, start.x, end.x),
    vertical: position(source.height, crop.vertical, start.y, end.y)
  }
}
