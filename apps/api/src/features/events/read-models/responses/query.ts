import { collectsResponses, type RsvpAnswer } from "@csk-hub/shared/features/events/model"
import { eq } from "drizzle-orm"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import { eventGroupContext, type EventsAccess, readEvents, targetFacts } from "../../access"
import { listActiveAudience, listResponses } from "../../responses"

export type EventResponsesView = NonNullable<Awaited<ReturnType<typeof getEventResponses>>>

/** For those who manage the Event: its organisers and Admins. They see the comments and Absence reasons too. */
export async function getEventResponses(
  events: EventsAccess,
  { eventId, now = new Date() }: { eventId: string; now?: Date }
) {
  return readEvents(events, async (tx, { access, facts }) => {
    const [row] = await tx
      .select({
        id: event.id,
        type: event.type,
        status: event.status,
        organiserGroupId: event.organiserGroupId,
        createdBy: event.createdBy,
        seriesId: event.seriesId,
        participationMode: event.participationMode,
        startsAt: event.startsAt,
        audienceMembership: event.audienceMembership,
        visibility: event.visibility,
        audienceAll: event.audienceAll,
        respondBy: event.respondBy
      })
      .from(event)
      .where(eq(event.id, eventId))
    if (!row || row.status === "Draft") return null
    const targets = await tx
      .select({
        ...eventTargetColumns
      })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, row.id))
    const audiences = targetFacts(facts, targets)
    if (
      !access.can({
        action: "event.manage",
        context: { ...eventGroupContext(facts, row.organiserGroupId), event: row, targets: audiences }
      })
    )
      return null
    const responses = await listResponses(tx, row.id)
    if (!collectsResponses(row.participationMode) && responses.length === 0) return null

    const audience = await listActiveAudience(tx, row, now)
    const answered = new Set(responses.map(({ userId }) => userId))
    const count = (answer: RsvpAnswer) => responses.filter((response) => response.answer === answer).length
    return {
      counts: { Yes: count("Yes"), No: count("No"), Maybe: count("Maybe") },
      responses: responses.map((response) => ({
        userId: response.userId,
        name: response.name,
        answer: response.answer,
        associationStatus: response.associationStatus,
        respondedAt: response.respondedAt,
        comment: response.comment,
        absenceReasonId: response.absenceReasonId,
        reasonLabel: response.reasonLabel,
        reasonText: response.reasonText,
        late: row.respondBy !== null && response.respondedAt > row.respondBy
      })),
      notAnswered: audience.filter(({ id }) => !answered.has(id)).sort((a, b) => a.name.localeCompare(b.name, "sv"))
    }
  })
}
