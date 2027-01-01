import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberProfilePage, MemberProfileSkeleton } from "@/features/members"
import { memberProfileQuery } from "@/features/members/queries"
import { memberHistoryQuery } from "@/features/org-structure/queries"

// Member IDs are Better Auth's own, not UUIDs.
export const Route = createFileRoute("/_app/members/$memberId/")({
  loader: async ({ context, location, params }) => {
    const query = memberProfileQuery(params.memberId)
    await load(context, location, query, memberHistoryQuery(params.memberId))
    const view = context.queryClient.getQueryData(query.queryKey)
    return { title: view?.profile.name }
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: MemberProfileSkeleton,
  component: MemberProfileRoute
})

function MemberProfileRoute() {
  const { memberId } = Route.useParams()
  return <MemberProfilePage memberId={memberId} />
}
