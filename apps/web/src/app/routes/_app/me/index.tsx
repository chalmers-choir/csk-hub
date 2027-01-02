import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { useSession } from "@/core/auth/session"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberProfileSkeleton, OwnProfilePage } from "@/features/members"
import { memberProfileQuery } from "@/features/members/queries"
import { memberHistoryQuery } from "@/features/org-structure/queries"

export const Route = createFileRoute("/_app/me/")({
  loader: async ({ context, location }) => {
    const query = memberProfileQuery(context.session.user.id)
    await load(context, location, query, memberHistoryQuery(context.session.user.id))
    const view = context.queryClient.getQueryData(query.queryKey)
    return { title: view?.profile.name }
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: OwnProfilePending,
  component: OwnProfilePage
})

function OwnProfilePending() {
  const user = useSession()?.user
  return <MemberProfileSkeleton ownIdentity={user && { id: user.id, name: user.name, image: user.image ?? null }} />
}
