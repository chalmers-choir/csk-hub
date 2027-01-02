import { type CurrentCapabilities, getCurrentCapabilities } from "@csk-hub/api-client"
import { officialTypeOfPage } from "@/core/navigation/official-event-pages"
import { queryOptions, useQuery } from "@tanstack/react-query"
import { BRIEFLY_FRESH } from "./freshness"
import { read } from "./result"

/**
 * The signed-in User's name, photo, saved locale and application-wide capabilities. They are UI
 * hints for the shell and page gates only: every API operation enforces authority again.
 */
export const capabilitiesQuery = queryOptions({
  queryKey: ["capabilities"],
  staleTime: BRIEFLY_FRESH,
  queryFn: () => read(getCurrentCapabilities({ signal: AbortSignal.timeout(5_000) }))
})

/** The current capabilities, or undefined while they load or when signed out. */
export function useCapabilities(): CurrentCapabilities | undefined {
  return useQuery(capabilitiesQuery).data
}

type AdminPermissions = CurrentCapabilities["permissions"]

const adminPagePermissions = {
  users: "administerUsers",
  board: "manageOrganisation",
  choirs: "manageOrganisation",
  "choir-positions": "manageOrganisation",
  committees: "manageOrganisation",
  "gig-groups": "manageGigGroups",
  rehearsals: "scheduleRehearsals",
  events: "administerEvents",
  notifications: "broadcastNotifications"
} as const satisfies Record<string, keyof AdminPermissions>

/** The Admin menu contains pages for several independent capabilities. */
export function canOpenAdmin(permissions: AdminPermissions) {
  if (permissions.admin || permissions.officialEventTypes.length > 0) return true
  return Object.values(adminPagePermissions).some((permission) => permissions[permission])
}

/** New Admin pages default to full Admin access; only explicitly delegated sections use a different capability. */
export function canOpenAdminPage(permissions: AdminPermissions, pathname: string) {
  if (pathname === "/admin") return canOpenAdmin(permissions)
  const [, , section, page] = pathname.split("/")
  if (section === "official-events") {
    const type = officialTypeOfPage(page)
    return type ? permissions.officialEventTypes.includes(type) : permissions.admin
  }
  const capability = Object.hasOwn(adminPagePermissions, section)
    ? adminPagePermissions[section as keyof typeof adminPagePermissions]
    : "admin"
  return permissions[capability]
}
