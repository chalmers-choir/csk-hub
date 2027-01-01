import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { ChangeLogScreen, ChangeLogScreenSkeleton } from "@/features/change-log"
import { changeLogQuery, changeLogSearch } from "@/features/change-log/queries"
import { usersQuery } from "@/features/user-management/queries"

export const Route = createFileRoute("/_app/admin/change-log")({
  staticData: { crumbLayout: "reading", crumb: "adminChangeLog" },
  validateSearch: changeLogSearch,
  loaderDeps: ({ search }) => ({ member: search.member }),
  loader: ({ context, location, deps }) => load(context, location, changeLogQuery(deps.member), usersQuery),
  head: ({ match }) => pageTitle(match, match.context.t("ChangeLog.title")),
  pendingComponent: ChangeLogScreenSkeleton,
  component: ChangeLogRoute
})

function ChangeLogRoute() {
  return <ChangeLogScreen member={Route.useSearch().member} />
}
