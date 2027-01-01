import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { LocationsScreen, LocationsScreenSkeleton } from "@/features/events"
import { locationsQuery } from "@/features/events/queries"

export const Route = createFileRoute("/_app/admin/events/locations")({
  staticData: { crumbLayout: "editor", crumb: "adminEventLocations" },
  loader: ({ context, location }) => load(context, location, locationsQuery),
  head: ({ match }) => pageTitle(match, match.context.t("Events.locations.title")),
  pendingComponent: LocationsScreenSkeleton,
  component: LocationsScreen
})
