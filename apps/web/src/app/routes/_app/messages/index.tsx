import { createFileRoute } from "@tanstack/react-router"
import { NoConversationChosen } from "@/features/messaging"

export const Route = createFileRoute("/_app/messages/")({
  staticData: { pane: true },
  component: NoConversationChosen
})
