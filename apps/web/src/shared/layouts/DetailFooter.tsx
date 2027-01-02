import { createContext, useContext, type ReactNode } from "react"
import { createPortal } from "react-dom"

/** A mobile reading pane owns a sibling footer. Keep the editor in its feature's React context
 * while placing its DOM outside the scrolling content. Desktop uses the usual inline flow. */
export const DetailFooterSlot = createContext<{ target: HTMLElement | null } | null>(null)

export function DetailFooter({ children }: { children: ReactNode }) {
  const slot = useContext(DetailFooterSlot)
  if (!slot) return children
  return slot.target ? createPortal(children, slot.target) : null
}
