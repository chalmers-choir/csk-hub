/** Half-speed initial pull, then continuously increasing resistance instead of a hard stop. */
export function elasticDistance(pixels: number) {
  const distance = Math.abs(pixels)
  const initial = Math.min(distance, 128) * 0.5
  const extra = 90 * (1 - Math.exp(-Math.max(0, distance - 128) / 180))
  return Math.sign(pixels) * (initial + extra)
}
