import { createFileRoute } from "@tanstack/react-router"
import { forbidden, MissingOrForbidden } from "@/app/ErrorScreens"
import { load } from "@/app/pages"
import { canOpenAdminPage, capabilitiesQuery } from "@/core/api-client/capabilities"

/** The Admin overview and its pages use the same capabilities as the menu; unspecified pages remain Admin-only. */
export const Route = createFileRoute("/_app/admin")({
  staticData: { crumb: "admin" },
  beforeLoad: async ({ context, location }) => {
    await load(context, location, capabilitiesQuery)
    const permissions = context.queryClient.getQueryData(capabilitiesQuery.queryKey)?.permissions
    if (!permissions || !canOpenAdminPage(permissions, location.pathname)) throw forbidden()
    return { adminPermissions: permissions }
  },
  notFoundComponent: MissingOrForbidden
})
