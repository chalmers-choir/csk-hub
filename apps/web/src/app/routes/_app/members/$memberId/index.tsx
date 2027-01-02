import { createFileRoute } from "@tanstack/react-router"
import { Suspense } from "react"
import { PagePending } from "@/app/PagePending"
import { load, startLoading } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberProfilePage, MemberProfileSkeleton } from "@/features/members"
import { memberFromDirectory, memberProfileQuery } from "@/features/members/queries"
import { memberHistoryQuery } from "@/features/org-structure/queries"

// Member IDs are Better Auth's own, not UUIDs.
export const Route = createFileRoute("/_app/members/$memberId/")({
  loader: async ({ context, location, params }) => {
    const query = memberProfileQuery(params.memberId)
    const history = memberHistoryQuery(params.memberId)
    const known = memberFromDirectory(context.queryClient, params.memberId)
    if (known) {
      startLoading(context, query)
      startLoading(context, history)
    } else await load(context, location, query, history)
    const view = context.queryClient.getQueryData(query.queryKey)
    return { title: view?.profile.name ?? known?.name }
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: MemberProfilePending,
  component: MemberProfileRoute
})

function MemberProfilePending() {
  const { memberId } = Route.useParams()
  return <MemberProfileSkeleton memberId={memberId} />
}

function MemberProfileRoute() {
  const { memberId } = Route.useParams()
  return (
    // A boundary of its own: the router's still holds the page being left, and would keep it in the document, hidden.
    <Suspense
      fallback={
        <PagePending>
          <MemberProfilePending />
        </PagePending>
      }
    >
      <MemberProfilePage memberId={memberId} />
    </Suspense>
  )
}
