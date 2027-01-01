import { motion } from "motion/react"
import type { ReactNode } from "react"
import { springs } from "@/shared/ui/motion"
import { cn } from "@/shared/utils"

/**
 * Moves the rows below apart to make room while its content fades in, and back together as it leaves. Render it in an
 * `AnimatePresence`.
 */
export function Unfold({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <motion.div
      initial={{ height: 0, opacity: 0, filter: "blur(4px)" }}
      animate={{ height: "auto", opacity: 1, filter: "blur(0px)" }}
      exit={{ height: 0, opacity: 0, filter: "blur(4px)" }}
      transition={springs.unfold}
      // The padding keeps focus rings inside what the changing height clips.
      className="overflow-hidden"
    >
      <div className={cn("px-1 pt-3 pb-1", className)}>{children}</div>
    </motion.div>
  )
}
