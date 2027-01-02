import { parseSafeInternalPath } from "@csk-hub/shared/core/navigation/navigation-utils"
import type { HistoryState, ParsedLocation } from "@tanstack/react-router"

type Origin = { href: string; index: number }

declare module "@tanstack/react-router" {
  interface HistoryState {
    referenceOrigin?: Origin
  }
}

/** Only application sections can be an origin. Labels never contain cached member or content titles. */
function section(
  path: string
): "routes.home" | "messages" | "news" | "events" | "members" | "admin" | "routes.account" | undefined {
  const [, first] = path.split("/")
  switch (first) {
    case "":
      return "routes.home"
    case "messages":
    case "news":
    case "events":
    case "members":
    case "admin":
      return first
    case "me":
      return "routes.account"
    default:
      return undefined
  }
}

export function referenceOrigin(location: Pick<ParsedLocation, "href" | "state">): HistoryState {
  const href = parseSafeInternalPath(location.href)
  if (!href || !section(new URL(href, "https://hub.invalid").pathname)) return {}
  return { referenceOrigin: { href, index: location.state.__TSR_index } }
}

/** State is a hint, not an authorization grant. Never follow an external or same-page address. */
export function breadcrumbOrigin(location: Pick<ParsedLocation, "pathname" | "state">) {
  const origin = location.state.referenceOrigin
  if (!origin || typeof origin.href !== "string" || !Number.isSafeInteger(origin.index) || origin.index < 0)
    return undefined
  const href = parseSafeInternalPath(origin.href)
  if (!href) return undefined
  const { pathname } = new URL(href, "https://hub.invalid")
  if (pathname.replace(/\/$/, "") === location.pathname.replace(/\/$/, "")) return undefined
  const label = section(pathname)
  if (!label) return undefined
  return { href, label, canGoBack: origin.index + 1 === location.state.__TSR_index }
}
