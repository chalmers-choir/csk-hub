import { useEffect, useRef, useState } from "react"

/** True for a moment after `index` changes from one slot to another, while the mark slides across. */
export function useIsMoving(index: number, duration = 250) {
  const [moving, setMoving] = useState(false)
  const previous = useRef(index)

  useEffect(() => {
    const from = previous.current
    previous.current = index
    if (from === index || from === -1 || index === -1) return
    setMoving(true)
    const timer = window.setTimeout(() => setMoving(false), duration)
    return () => window.clearTimeout(timer)
  }, [index, duration])

  return moving
}
