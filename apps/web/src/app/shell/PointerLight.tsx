import { type MotionValue, motion, useReducedMotion, useSpring } from "motion/react"
import { type PointerEvent, useEffect, useRef } from "react"
import { cn } from "@/shared/utils"

type PointerSample = { target: HTMLElement; clientX: number; clientY: number }

/** Where the light over a bar is. It trails the pointer, but starts where it enters rather than where it last left. */
export function usePointerLight() {
  const reduceMotion = useReducedMotion()
  const x = useSpring(0, { stiffness: 350, damping: 35 })
  const y = useSpring(0, { stiffness: 350, damping: 35 })
  const frame = useRef<number | undefined>(undefined)
  const sample = useRef<PointerSample | undefined>(undefined)

  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    },
    []
  )

  function apply({ target, clientX, clientY }: PointerSample, jump: boolean) {
    const box = target.getBoundingClientRect()
    const move = jump || reduceMotion ? "jump" : "set"
    // Convert CSS pixels to the bar's own coordinate space even during the pressed-state scale.
    x[move](((clientX - box.left) / (box.width || 1)) * target.offsetWidth)
    y[move](((clientY - box.top) / (box.height || 1)) * target.offsetHeight)
  }

  function follow(event: PointerEvent<HTMLElement>, { jump = false } = {}) {
    const next = { target: event.currentTarget, clientX: event.clientX, clientY: event.clientY }
    if (jump || reduceMotion) {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
      frame.current = undefined
      sample.current = undefined
      apply(next, true)
      return
    }
    sample.current = next
    if (frame.current === undefined)
      frame.current = requestAnimationFrame(() => {
        frame.current = undefined
        const latest = sample.current
        sample.current = undefined
        if (latest?.target.isConnected) apply(latest, false)
      })
  }

  return { x, y, follow }
}

const wash = "radial-gradient(6rem circle, color-mix(in oklab, var(--light) 14%, transparent), transparent)"
const line = "linear-gradient(90deg, transparent, color-mix(in oklab, var(--primary), white 25%), transparent)"

/**
 * Move the two fixed gradients on the compositor rather than repainting a changing gradient on every spring frame.
 * Fixed edge masks retain the soft wash and the glow under the navigation mark.
 */
export function PointerLight({ x, y }: { x: MotionValue<number>; y: MotionValue<number> }) {
  const layer =
    "pointer-events-none absolute inset-x-0 overflow-hidden mask-x-from-[calc(100%-2rem)] opacity-0 group-hover/bar:opacity-100 group-data-pressed/bar:opacity-100 motion-safe:transition-opacity motion-safe:duration-300"

  return (
    <>
      <span
        aria-hidden="true"
        className={cn(layer, "inset-y-0 mask-y-from-55% [--light:var(--primary)] dark:[--light:var(--foreground)]")}
      >
        <motion.span
          style={{ x, y, backgroundImage: wash }}
          data-pointer-wash=""
          className="absolute -top-24 -left-24 size-48 will-change-transform"
        />
      </span>
      <span aria-hidden="true" className={cn(layer, "bottom-1.5 h-0.5")}>
        <motion.span
          style={{ x, backgroundImage: line }}
          data-pointer-line=""
          className="absolute inset-y-0 -left-28 w-56 will-change-transform"
        />
      </span>
    </>
  )
}
