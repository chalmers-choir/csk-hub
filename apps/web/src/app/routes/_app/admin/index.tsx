import { createFileRoute } from "@tanstack/react-router"
import { startLoading } from "@/app/pages"
import { AdminScreen } from "@/app/screens/AdminScreen"
import { pageTitle } from "@/core/navigation/page-title"
import { adminOverviewQuery } from "@/features/org-structure/queries"

export const Route = createFileRoute("/_app/admin/")({
  loader: ({ context }) => {
    if (context.adminPermissions.manageOrganisation) startLoading(context, adminOverviewQuery)
  },
  head: ({ match }) => pageTitle(match, match.context.t("Admin.title")),
  component: AdminScreen
})
