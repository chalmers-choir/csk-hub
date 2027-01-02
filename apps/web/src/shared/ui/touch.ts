/** A touch this close to the side of the screen belongs to the browser's own back and forward swipes. */
const SCREEN_EDGE = 24

/** How far a touch moves before its direction is clear. */
export const TOUCH_SLOP = 8

export type TouchOrigin = { id: number; x: number; y: number }

/** Where a one-finger gesture starts, or null for a touch that is left to the browser. */
export function touchOrigin(event: TouchEvent): TouchOrigin | null {
  if (event.touches.length !== 1) return null
  const { identifier, clientX, clientY } = event.touches[0]
  if (clientX <= SCREEN_EDGE || clientX >= window.innerWidth - SCREEN_EDGE) return null
  return { id: identifier, x: clientX, y: clientY }
}

/** How far that finger has moved, or null once another finger joins or the browser has taken over. */
export function touchMovement(event: TouchEvent, origin: TouchOrigin) {
  const touch = event.touches[0]
  if (event.touches.length !== 1 || touch.identifier !== origin.id || !event.cancelable) return null
  return { dx: touch.clientX - origin.x, dy: touch.clientY - origin.y }
}
