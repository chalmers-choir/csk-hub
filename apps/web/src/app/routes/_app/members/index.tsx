import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberDirectoryScreen, MemberDirectorySkeleton } from "@/features/members"
import { directoryQuery, directoryRequest, directorySearch } from "@/features/members/queries"

export const Route = createFileRoute("/_app/members/")({
  validateSearch: directorySearch,
  // Keep the same route mounted while the screen filters and mirrors the query in the URL.
  loader: ({ context, location, cause }) => {
    if (cause === "stay") return
    const request = directoryRequest(directorySearch.parse(location.search))
    return load(context, location, directoryQuery(request))
  },
  head: ({ match }) => pageTitle(match, match.context.t("MemberProfiles.directoryTitle")),
  pendingComponent: MemberDirectorySkeleton,
  component: MemberDirectoryRoute
})

function MemberDirectoryRoute() {
  return <MemberDirectoryScreen search={directoryRequest(Route.useSearch())} />
}
