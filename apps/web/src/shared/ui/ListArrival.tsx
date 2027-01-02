import { AnimatePresence, motion } from "motion/react"
import { type ReactNode, useContext } from "react"
import { RevealPageContext } from "./Reveal"

/** Only new rows fade in; survivors animate their position if the list's ordering changes. */
export function ListArrivals({ children, initial = true }: { children: ReactNode; initial?: boolean }) {
  const reveal = useContext(RevealPageContext)
  return <AnimatePresence initial={initial && reveal}>{children}</AnimatePresence>
}

const movement = {
  layout: { duration: 0.24, ease: "easeOut" },
  opacity: { duration: 0.22, ease: "easeOut" },
  y: { duration: 0.22, ease: "easeOut" }
} as const

type ArrivalProps = { children: ReactNode; layoutDependency?: string; className?: string }

export function ArrivingRow({ children, layoutDependency, className }: ArrivalProps) {
  return (
    <motion.li
      className={className}
      layout="position"
      layoutDependency={layoutDependency}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={movement}
    >
      {children}
    </motion.li>
  )
}

export function ArrivingSection({ children, layoutDependency, className }: ArrivalProps) {
  return (
    <motion.section
      className={className}
      layout="position"
      layoutDependency={layoutDependency}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={movement}
    >
      {children}
    </motion.section>
  )
}
