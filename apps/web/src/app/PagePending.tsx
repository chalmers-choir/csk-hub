import { useMatch } from "@tanstack/react-router"
import { createContext, useContext, useLayoutEffect, type ReactNode } from "react"

export const PagePendingContext = createContext<(pathname: string) => void>(() => {})

/** Only a full page Suspense fallback, never a skeleton for a partial read or an interaction. */
export function PagePending({ children }: { children: ReactNode }) {
  const show = useContext(PagePendingContext)
  const pathname = useMatch({ strict: false, select: (match) => match.pathname })
  useLayoutEffect(() => show(pathname), [show, pathname])
  return children
}
