import { photoIds } from "@csk-hub/shared/features/rich-text/document"
import type { AuthorizationActor } from "@/core/authz"
import type { Database } from "@/core/db"
import { getCurrentEventPage } from "./calendar/event-page"
import { eventsAccess } from "./http/context"
import { getEventEditor } from "./read-models/editor/query"

export async function mayReadEventPhoto(
  database: Database,
  actor: AuthorizationActor,
  eventId: string,
  fileId: string
) {
  const access = eventsAccess(database, actor)
  const page = await getCurrentEventPage(access, { eventId, now: new Date() })
  if (page) return photoIds(page.description).includes(fileId)
  const editor = await getEventEditor(access, eventId)
  return !!editor && photoIds(editor.values.description).includes(fileId)
}
