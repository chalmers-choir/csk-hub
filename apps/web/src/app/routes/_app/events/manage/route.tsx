import { createFileRoute } from "@tanstack/react-router"

/** Managing Events: the ones the caller organises and new Events. */
export const Route = createFileRoute("/_app/events/manage")({
  staticData: { crumb: "eventsManage" }
})
