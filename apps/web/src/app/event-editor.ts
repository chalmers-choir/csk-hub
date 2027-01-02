import type { OfficialEventType } from "@csk-hub/shared/features/events/model"
import { type ParsedLocation, redirect } from "@tanstack/react-router"
import { capabilitiesQuery } from "@/core/api-client/capabilities"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { eventEditorLink, officialTypeOfForm } from "@/features/events/editor-links"
import { eventEditorQuery } from "@/features/events/queries"
import { load, type RouterContext } from "./pages"

/** Loads an Event's editor, and sends the caller to the one that belongs to the Event's type. */
export async function loadEventEditor(
  context: RouterContext,
  location: ParsedLocation,
  { eventId, adminType }: { eventId: string; adminType: OfficialEventType | null }
) {
  const query = eventEditorQuery(eventId)
  await load(context, location, query, capabilitiesQuery)

  const editor = context.queryClient.getQueryData(query.queryKey)
  const permissions = context.queryClient.getQueryData(capabilitiesQuery.queryKey)?.permissions
  const officialType = editor ? officialTypeOfForm(editor.values, editor.options.groups) : null
  const hasAdminPage = officialType !== null && permissions?.officialEventTypes.includes(officialType)
  const belongsTo = hasAdminPage ? officialType : null
  if (belongsTo !== adminType) throw redirect({ ...eventEditorLink(eventId, belongsTo), replace: true })

  return namedPage(context.queryClient, query.queryKey, (data) => data.title)
}
