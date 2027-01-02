import type { MouseEvent } from "react"
import { scrollPageToTop } from "./PageScroller"

export function isCurrentTab(pathname: string | null, href: string) {
  return pathname === href || (href !== "/" && pathname === `${href}/`)
}

/** A tap on the overview keeps its filters and history entry. An active section's detail is still a navigation. */
export function reselectTab(
  event: Pick<
    MouseEvent,
    "button" | "defaultPrevented" | "metaKey" | "altKey" | "ctrlKey" | "shiftKey" | "preventDefault"
  >,
  pathname: string | null,
  href: string,
  idle: boolean
) {
  if (
    !idle ||
    !isCurrentTab(pathname, href) ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey
  )
    return false
  event.preventDefault()
  scrollPageToTop()
  return true
}
