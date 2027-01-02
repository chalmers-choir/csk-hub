import { createFileRoute } from "@tanstack/react-router"
import { Suspense } from "react"
import { PagePending } from "@/app/PagePending"
import { load, parseUuid, startLoading } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { PostScreen, PostScreenSkeleton } from "@/features/posts"
import { postFromFeed, postQuery } from "@/features/posts/queries"

export const Route = createFileRoute("/_app/news/$postId/")({
  staticData: { crumbLayout: "reading", namedCrumb: true, fullScreenDetail: true },
  params: { parse: ({ postId }) => ({ postId: parseUuid(postId) }) },
  loader: async ({ context, location, params }) => {
    const query = postQuery(params.postId)
    const known = postFromFeed(context.queryClient, params.postId)
    if (known) startLoading(context, query)
    else await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (post) => post.title, known?.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: PostPending,
  component: PostRoute
})

function PostPending() {
  const { postId } = Route.useParams()
  return <PostScreenSkeleton postId={postId} />
}

function PostRoute() {
  const { postId } = Route.useParams()
  return (
    // A boundary of its own: the router's still holds the page being left, and would keep it in the document, hidden.
    <Suspense
      fallback={
        <PagePending>
          <PostPending />
        </PagePending>
      }
    >
      <PostScreen postId={postId} />
    </Suspense>
  )
}
