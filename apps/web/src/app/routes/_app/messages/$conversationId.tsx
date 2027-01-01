import { createFileRoute, redirect } from "@tanstack/react-router"
import { load, parseUuid } from "@/app/pages"
import { ConversationPage, ConversationScreenSkeleton } from "@/features/messaging"
import { conversationQuery } from "@/features/messaging/queries"

export const Route = createFileRoute("/_app/messages/$conversationId")({
  staticData: { pane: true },
  params: { parse: ({ conversationId }) => ({ conversationId: parseUuid(conversationId) }) },
  beforeLoad: ({ location, params }) => {
    // Older Messages load in place now; an address that paged back with `?before=` opens the newest.
    if ("before" in location.search) throw redirect({ to: "/messages/$conversationId", params, replace: true })
  },
  loader: ({ context, location, params }) => load(context, location, conversationQuery(params.conversationId)),
  pendingComponent: ConversationScreenSkeleton,
  component: ConversationRoute
})

function ConversationRoute() {
  const { conversationId } = Route.useParams()
  return <ConversationPage conversationId={conversationId} />
}
