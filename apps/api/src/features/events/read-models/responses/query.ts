import { collectsResponses, type RsvpAnswer, stockholmDate } from "@csk-hub/shared/features/events/model"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { eq, sql } from "drizzle-orm"
import { event, eventTarget } from "@/core/db/schema/events"
import { getGroupAuthorizationFacts, listMembershipsOnDate } from "@/features/org-structure"
import { eventGroupContext, targetFacts, type EventsAccess } from "../../access"
import { listActiveAudience, listResponses } from "../../responses"

export type EventResponsesView = NonNullable<Awaited<ReturnType<typeof getEventResponses>>>

/** For those managing the Event. Reasons and comments remain exclusive to Admins. */
export async function getEventResponses(
  { database, authorize }: EventsAccess,
  { eventId, now = new Date() }: { eventId: string; now?: Date }
) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const [row] = await tx
      .select({
        id: event.id,
        type: event.type,
        status: event.status,
        organiserGroupId: event.organiserGroupId,
        seriesId: event.seriesId,
        participationMode: event.participationMode,
        startsAt: event.startsAt,
        respondBy: event.respondBy
      })
      .from(event)
      .where(eq(event.id, eventId))
    if (!row || row.status === "Draft") return null
    const facts = await getGroupAuthorizationFacts(tx, actor.userId)
    const targets = await tx
      .select({ groupId: eventTarget.groupId, voiceFamily: eventTarget.voiceFamily })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, row.id))
    const audiences = targetFacts(facts, targets)
    if (
      !access.can({
        action: "event.read",
        context: { ...eventGroupContext(facts, row.organiserGroupId), event: row, targets: audiences }
      })
    )
      return null
    const responses = await listResponses(tx, row.id)
    if (!collectsResponses(row.participationMode) && responses.length === 0) return null

    // For a whole-choir rehearsal, use the voice in this choir on the event date, never a voice
    // from another choir or a person's current membership. Erased and unassigned members have no voice.
    const target = audiences.length === 1 ? audiences[0] : undefined
    const choirId =
      row.type === "Rehearsal" && target?.groupType === "choir" && target.voiceFamily === null ? target.groupId : null
    const voices = new Map<string, Voice>()
    if (choirId) {
      const memberships = await listMembershipsOnDate(tx, { date: stockholmDate(row.startsAt), groupIds: [choirId] })
      for (const { userId, groupType, choirId: membershipChoir, voice } of memberships) {
        if (groupType === "section" && membershipChoir === choirId && voice) voices.set(userId, voice)
      }
    }
    const voiceOf = (id: string | null) => (id ? (voices.get(id) ?? null) : null)
    const audience = await listActiveAudience(tx, row, now)
    const answered = new Set(responses.map(({ userId }) => userId))
    const count = (answer: RsvpAnswer) => responses.filter((response) => response.answer === answer).length
    return {
      includesPrivateDetails: actor.isAdmin,
      groupByVoice: choirId !== null,
      counts: { Yes: count("Yes"), No: count("No"), Maybe: count("Maybe") },
      responses: responses.map((response) => ({
        userId: response.userId,
        name: response.name,
        voice: voiceOf(response.userId),
        answer: response.answer,
        respondedAt: response.respondedAt,
        comment: actor.isAdmin ? response.comment : null,
        absenceReasonId: actor.isAdmin ? response.absenceReasonId : null,
        reasonLabel: actor.isAdmin ? response.reasonLabel : null,
        reasonText: actor.isAdmin ? response.reasonText : null,
        late: row.respondBy !== null && response.respondedAt > row.respondBy
      })),
      notAnswered: audience
        .filter(({ id }) => !answered.has(id))
        .map((member) => ({ ...member, voice: voiceOf(member.id) }))
        .sort((a, b) => a.name.localeCompare(b.name, "sv"))
    }
  })
}
