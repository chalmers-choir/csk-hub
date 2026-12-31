import { MotionConfig, motion } from "motion/react"
import type { ReactNode } from "react"

/**
 * Fades and lifts an item when it first mounts, with a short stagger for each loaded list.
 */
export function Reveal({
  order = 0,
  children,
  className
}: {
  order?: number
  children: ReactNode
  className?: string
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        className={className}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        // Capped, so the last card of a long page does not trail in long after the first.
        transition={{ duration: 0.25, ease: "easeOut", delay: Math.min(order, 8) * 0.04 }}
      >
        {children}
      </motion.div>
    </MotionConfig>
  )
}
