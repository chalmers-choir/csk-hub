import { OFFICIAL_EVENT_TYPES, type OfficialEventType } from "@csk-hub/shared/features/events/model"
import type { CrumbLabel } from "./breadcrumbs"

/** Each official Event type's Admin page: the `$page` in its address, and its name. */
export const OFFICIAL_EVENT_PAGES = {
  Concert: { page: "concerts", label: "adminConcerts" },
  Gig: { page: "gigs", label: "adminGigs" },
  Körmöte: { page: "choir-meetings", label: "adminChoirMeetings" },
  Social: { page: "social-events", label: "adminSocialEvents" },
  Rehearsal: { page: "rehearsals", label: "eventsRehearsals" },
  Rephelg: { page: "rephelg", label: "adminRephelg" }
} as const satisfies Record<OfficialEventType, { page: string; label: CrumbLabel }>

export function officialTypeOfPage(page: string | undefined): OfficialEventType | undefined {
  return OFFICIAL_EVENT_TYPES.find((type) => OFFICIAL_EVENT_PAGES[type].page === page)
}
