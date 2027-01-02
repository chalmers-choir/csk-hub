import { motion } from "motion/react"
import { createContext, useContext, type ReactNode } from "react"

export const RevealPageContext = createContext(true)

/**
 * Fades and lifts an item when it first mounts, with a short stagger for each loaded list.
 */
export function Reveal({
  order = 0,
  interaction = false,
  children,
  className
}: {
  order?: number
  interaction?: boolean
  children: ReactNode
  className?: string
}) {
  const pageReveal = useContext(RevealPageContext)
  const enabled = interaction || pageReveal
  return (
    <motion.div
      className={className}
      data-reveal-motion={enabled ? "enabled" : "none"}
      initial={enabled ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      // Capped, so the last card of a long page does not trail in long after the first.
      transition={{ duration: 0.25, ease: "easeOut", delay: Math.min(order, 8) * 0.04 }}
    >
      {children}
    </motion.div>
  )
}
