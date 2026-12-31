import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { createFileRoute } from "@tanstack/react-router"
import { forbidden, MissingOrForbidden } from "@/app/ErrorScreens"
import { load } from "@/app/pages"
import { capabilitiesQuery } from "@/core/api-client/capabilities"

/**
 * Full administration remains Admin-only. Existing rehearsal schedulers may also open the
 * overview and schedule page, but no other Admin route. API authorization is unchanged.
 */
export const Route = createFileRoute("/_app/admin")({
  staticData: { crumb: "admin" },
  beforeLoad: async ({ context, location }) => {
    if (hasAdminRole(context.session.user.role)) return { fullAdmin: true }
    const path = location.pathname
    if (path !== "/admin" && path !== "/admin/rehearsals") throw forbidden()
    await load(context, location, capabilitiesQuery)
    if (!context.queryClient.getQueryData(capabilitiesQuery.queryKey)?.permissions.scheduleRehearsals) throw forbidden()
    return { fullAdmin: false }
  },
  notFoundComponent: MissingOrForbidden
})
