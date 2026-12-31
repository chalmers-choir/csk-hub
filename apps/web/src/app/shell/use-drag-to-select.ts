import { type MouseEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import { slotIndexAt } from "./quick-access"

/** How far a finger must travel along the bar before a press becomes a drag. */
const DRAG_THRESHOLD_PX = 8

/** How long after a drag or an opening press a stray click is still swallowed. */
const CLICK_SWALLOW_MS = 350

/**
 * Lets a finger slide along the row of slots: past a small threshold the press becomes a drag that reports the slot
 * under the finger, and releasing selects it. A press that never moves stays an ordinary tap on the slot it hit.
 * A gesture may also begin off the row, on the collapsed bar, so one motion can expand the bar and pick a slot;
 * `swallowTap` then keeps a press that never moves from also tapping whichever slot the bar opened under it.
 * `pressed` is true while a finger (not a mouse) is down.
 */
export function useDragToSelect(
  rowRef: RefObject<HTMLElement | null>,
  slotCount: number,
  onSelect: (index: number) => void
) {
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [pressed, setPressed] = useState(false)
  const stopGesture = useRef<(() => void) | null>(null)
  const suppressClick = useRef(false)
  const suppressTimer = useRef<number | undefined>(undefined)

  useEffect(
    () => () => {
      stopGesture.current?.()
      window.clearTimeout(suppressTimer.current)
    },
    []
  )

  /**
   * Swallows the click the browser may still fire for a press that dragged or that opened the bar. iOS sends it a beat
   * after the finger lifts, and may send it even after cancelling the touch, so it is held off until that click arrives
   * or a short while has passed, rather than for a single tick.
   */
  const swallowNextClick = () => {
    suppressClick.current = true
    window.clearTimeout(suppressTimer.current)
    suppressTimer.current = window.setTimeout(() => {
      suppressClick.current = false
    }, CLICK_SWALLOW_MS)
  }

  // Measured live, so a finger maps onto the slots as drawn even while the row is still scaling in.
  const indexAt = (clientX: number) => {
    const row = rowRef.current?.getBoundingClientRect()
    return row ? slotIndexAt(clientX - row.left, row.width, slotCount) : null
  }

  const startGesture = (event: PointerEvent<HTMLElement>, { swallowTap = false } = {}) => {
    // A second finger while one is already down is ignored.
    if (event.button !== 0 || stopGesture.current) return
    const { pointerId, clientX: startX } = event
    let dragging = false
    if (event.pointerType !== "mouse") setPressed(true)
    // Armed from the start: the bar opening under the finger can make the browser cancel the touch.
    if (swallowTap) swallowNextClick()

    // Window listeners follow the pointer wherever it goes: from the collapsed bar onto the row, or off the bar.
    const move = (moved: globalThis.PointerEvent) => {
      if (moved.pointerId !== pointerId) return
      if (!dragging && Math.abs(moved.clientX - startX) < DRAG_THRESHOLD_PX) return
      dragging = true
      setDragIndex(indexAt(moved.clientX))
    }
    const end = (ended: globalThis.PointerEvent) => {
      if (ended.pointerId !== pointerId) return
      stop()
      if (!(dragging || swallowTap)) return
      swallowNextClick()
      const index = dragging && ended.type === "pointerup" ? indexAt(ended.clientX) : null
      if (index !== null) onSelect(index)
    }
    const stop = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", end)
      window.removeEventListener("pointercancel", end)
      stopGesture.current = null
      setPressed(false)
      setDragIndex(null)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", end)
    window.addEventListener("pointercancel", end)
    stopGesture.current = stop
  }

  const onClickCapture = (event: MouseEvent<HTMLElement>) => {
    if (!suppressClick.current) return
    suppressClick.current = false
    event.preventDefault()
    event.stopPropagation()
  }

  return { dragIndex, pressed, startGesture, onClickCapture }
}
