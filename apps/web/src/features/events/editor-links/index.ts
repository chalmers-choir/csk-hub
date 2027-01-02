import type { GroupType } from "@csk-hub/shared/core/org-structure"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import { type EventType, type OfficialEventType, officialTypeOf } from "@csk-hub/shared/features/events/model"
import { linkOptions } from "@tanstack/react-router"
import { useCapabilities } from "@/core/api-client/capabilities"
import { OFFICIAL_EVENT_PAGES } from "@/core/navigation/official-event-pages"
import type { EventFormOptions } from "../queries"

type LabelledEvent = {
  id: string
  type: EventType
  audienceAll: boolean
  targets: readonly { group: { type: GroupType } | null }[]
}

/** The official type of an Event as its form holds it. */
export function officialTypeOfForm(
  { type, audienceAll, targets }: Pick<EventFormValues, "type" | "audienceAll" | "targets">,
  groups: EventFormOptions["groups"]
) {
  const groupTypeOf = (groupId: string) => groups.find(({ id }) => id === groupId)?.label.type ?? null
  return officialTypeOf({
    type,
    audienceAll,
    targets: targets.map(({ groupId }) => ({ groupType: groupTypeOf(groupId) }))
  })
}

/** Where an Event is edited: on the Admin page of its official type, or else among My Events. */
export function eventEditorLink(eventId: string, adminType: OfficialEventType | null) {
  return adminType
    ? linkOptions({
        to: "/admin/official-events/$page/$eventId",
        params: { page: OFFICIAL_EVENT_PAGES[adminType].page, eventId }
      })
    : linkOptions({ to: "/events/manage/$eventId", params: { eventId } })
}

export function newEventLink(adminType: OfficialEventType | null, organiser?: string) {
  return adminType
    ? linkOptions({
        to: "/admin/official-events/$page/new",
        params: { page: OFFICIAL_EVENT_PAGES[adminType].page },
        search: { organiser }
      })
    : linkOptions({ to: "/events/manage/new", search: { organiser } })
}

export function eventListLink(adminType: OfficialEventType | null) {
  return adminType
    ? linkOptions({ to: "/admin/official-events/$page", params: { page: OFFICIAL_EVENT_PAGES[adminType].page } })
    : linkOptions({ to: "/events/manage" })
}

/** Links to an Event's editor. Someone without its type's Admin page, who still manages it, edits it among My Events. */
export function useEventEditorLink() {
  const permissions = useCapabilities()?.permissions
  return ({ id, type, audienceAll, targets }: LabelledEvent) => {
    const groupTypes = targets.map(({ group }) => ({ groupType: group?.type ?? null }))
    const officialType = officialTypeOf({ type, audienceAll, targets: groupTypes })
    const hasAdminPage = officialType !== null && permissions?.officialEventTypes.includes(officialType)
    return eventEditorLink(id, hasAdminPage ? officialType : null)
  }
}
