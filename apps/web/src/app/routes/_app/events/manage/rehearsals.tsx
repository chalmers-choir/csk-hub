import { createFileRoute, redirect } from "@tanstack/react-router"
import { scheduleSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/manage/rehearsals")({
  staticData: { crumb: "eventsRehearsals" },
  validateSearch: scheduleSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/admin/rehearsals", search, replace: true })
  }
})
