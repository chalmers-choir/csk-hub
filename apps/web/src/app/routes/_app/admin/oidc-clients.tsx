import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { OidcClientsScreen, OidcClientsScreenSkeleton } from "@/features/oidc-clients"
import { oidcClientsQuery } from "@/features/oidc-clients/queries"

export const Route = createFileRoute("/_app/admin/oidc-clients")({
  staticData: { crumbLayout: "clients", crumb: "adminOidcClients" },
  loader: ({ context, location }) => load(context, location, oidcClientsQuery),
  head: ({ match }) => pageTitle(match, match.context.t("OidcClients.title")),
  pendingComponent: OidcClientsScreenSkeleton,
  component: OidcClientsScreen
})
