import { createFileRoute, redirect } from "@tanstack/react-router"
import { Suspense } from "react"
import { PagePending } from "@/app/PagePending"
import { load, parseUuid, startLoading } from "@/app/pages"
import { ConversationPage, ConversationScreenSkeleton } from "@/features/messaging"
import { conversationFromInbox, conversationQuery } from "@/features/messaging/queries"

export const Route = createFileRoute("/_app/messages/$conversationId")({
  staticData: { pane: true },
  params: { parse: ({ conversationId }) => ({ conversationId: parseUuid(conversationId) }) },
  beforeLoad: ({ location, params }) => {
    // Older Messages load in place now; an address that paged back with `?before=` opens the newest.
    if ("before" in location.search) throw redirect({ to: "/messages/$conversationId", params, replace: true })
  },
  loader: async ({ context, location, params }) => {
    const query = conversationQuery(params.conversationId)
    if (conversationFromInbox(context.queryClient, params.conversationId)) startLoading(context, query)
    else await load(context, location, query)
  },
  pendingComponent: ConversationPending,
  component: ConversationRoute
})

function ConversationPending() {
  const { conversationId } = Route.useParams()
  return <ConversationScreenSkeleton conversationId={conversationId} />
}

function ConversationRoute() {
  const { conversationId } = Route.useParams()
  return (
    // A boundary of its own, so that the page opens at once. Keyed, so that another Conversation shows its own name.
    <Suspense
      key={conversationId}
      fallback={
        <PagePending>
          <ConversationPending />
        </PagePending>
      }
    >
      <ConversationPage conversationId={conversationId} />
    </Suspense>
  )
}
