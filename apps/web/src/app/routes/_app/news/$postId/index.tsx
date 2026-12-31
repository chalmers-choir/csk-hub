import { createFileRoute } from "@tanstack/react-router"
import { load, parseUuid } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { PostScreen, PostScreenSkeleton } from "@/features/posts"
import { postQuery } from "@/features/posts/queries"

export const Route = createFileRoute("/_app/news/$postId/")({
  staticData: { crumbLayout: "reading", namedCrumb: true },
  params: { parse: ({ postId }) => ({ postId: parseUuid(postId) }) },
  loader: async ({ context, location, params }) => {
    const query = postQuery(params.postId)
    await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (post) => post.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: PostScreenSkeleton,
  component: PostRoute
})

function PostRoute() {
  const { postId } = Route.useParams()
  return <PostScreen postId={postId} />
}
