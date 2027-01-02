import { createFileRoute, notFound } from "@tanstack/react-router"
import { OFFICIAL_EVENT_PAGES, officialTypeOfPage } from "@/core/navigation/official-event-pages"

/** The Admin pages of one official Event type: its Events, a new one, and each one's editor. */
export const Route = createFileRoute("/_app/admin/official-events/$page")({
  staticData: {
    crumb: ({ page }) => {
      const type = officialTypeOfPage(page)
      return type && OFFICIAL_EVENT_PAGES[type].label
    }
  },
  beforeLoad: ({ params }) => {
    const adminType = officialTypeOfPage(params.page)
    if (!adminType) throw notFound()
    return { adminType }
  }
})
