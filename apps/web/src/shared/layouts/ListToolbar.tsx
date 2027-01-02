import type { ReactNode } from "react"
import { cn } from "@/shared/utils"

/** Groups a list's heading and controls in the normal scrolling flow. */
export function ListToolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-list-toolbar="" className={cn("flex flex-col gap-6", className)}>
      {children}
    </div>
  )
}
