import { documentMentions } from "@csk-hub/shared/features/references"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { queueMentions } from "@/core/realtime/mentions"
import { eventPath } from "@csk-hub/shared/core/navigation/site"
import { stockholmDate } from "@csk-hub/shared/core/dates"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { and, eq, exists, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm"
import { evaluatePermission } from "@/core/authz/policy-registry"
import { getEnv } from "@/core/config/env"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventTarget, eventTargetColumns } from "@/core/db/schema/events"
import { queueActivity, queueCoalescedActivity } from "@/core/realtime/outbox"
import { audienceMembersOn, getGroupAuthorizationFacts } from "@/features/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { listVoiceCapabilitiesByUser, lockVoiceCapabilityAudience } from "@/features/voice"
import { eventGroupContext, targetFacts } from "./access"
import { listPlaceHolders } from "./registrations/places"

export async function eventRefreshRecipients(tx: Transaction, selection: SQL) {
  if (!getEnv().REDIS_URL) return []
  const events = await tx
    .select({
      id: event.id,
      startsAt: event.startsAt,
      status: event.status,
      organiserGroupId: event.organiserGroupId,
      createdBy: event.createdBy,
      type: event.type,
      seriesId: event.seriesId,
      audienceMembership: event.audienceMembership,
      visibility: event.visibility,
      audienceAll: event.audienceAll
    })
    .from(event)
    .where(and(selection, ne(event.status, "Draft")))
  if (events.length === 0) return []

  const activeUsers = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(or(eq(user.banned, false), isNull(user.banned)))
  const targets = Map.groupBy(
    await tx
      .select({
        eventId: eventTarget.eventId,
        ...eventTargetColumns
      })
      .from(eventTarget)
      .where(
        inArray(
          eventTarget.eventId,
          events.map(({ id }) => id)
        )
      ),
    ({ eventId }) => eventId
  )

  const hasCapabilities = [...targets.values()].some((rules) => rules.some(({ voiceCapability }) => voiceCapability))
  if (hasCapabilities) await lockVoiceCapabilityAudience(tx, "shared")
  const capabilities = hasCapabilities
    ? await listVoiceCapabilitiesByUser(
        tx,
        activeUsers.map(({ id }) => id)
      )
    : new Map<string, VoiceDivision[]>()
  const facts = await getGroupAuthorizationFacts(tx)
  const appointmentsByUser = Map.groupBy(facts.positionAppointments, ({ userId }) => userId)
  const groupsByUser = Map.groupBy(facts.memberships, ({ userId }) => userId)
  const eventsByDay = Map.groupBy(events, ({ startsAt }) => stockholmDate(startsAt))
  const holders = Map.groupBy(
    await listPlaceHolders(
      tx,
      events.map(({ id }) => id)
    ),
    ({ eventId }) => eventId
  )
  const recipients = new Set<string>()
  const now = new Date()
  for (const [day, dailyEvents] of eventsByDay) {
    const memberOf = await audienceMembersOn(tx, day, capabilities)
    for (const row of dailyEvents) {
      const audienceTargets = targetFacts(facts, targets.get(row.id) ?? [])
      const withPlace = new Set(holders.get(row.id)?.map(({ userId }) => userId))
      for (const { id, role } of activeUsers) {
        if (recipients.has(id)) continue
        const actor = { userId: id, isAdmin: hasAdminRole(role) }
        const context = {
          ...eventGroupContext(
            {
              groups: facts.groups,
              memberships: groupsByUser.get(id) ?? [],
              positionAppointments: appointmentsByUser.get(id) ?? []
            },
            row.organiserGroupId
          ),
          event: row,
          targets: audienceTargets,
          member: memberOf(id),
          holdsPlace: withPlace.has(id),
          now
        }
        if (evaluatePermission(actor, { action: "event.view", context })) recipients.add(id)
      }
    }
  }
  return [...recipients]
}

/** Readers the description newly mentions, apart from the User who saved it. */
function newlyMentioned(
  readers: string[],
  actorId: string,
  description: RichTextDocument | null,
  previous: RichTextDocument | null
) {
  const mentions = documentMentions(description)
  const alreadyMentioned = documentMentions(previous)
  return readers.filter((id) => mentions.has(id) && !alreadyMentioned.has(id) && id !== actorId)
}

/** Notifies newly mentioned readers and returns them. It names the Event, never who wrote the text. */
export async function queueEventMentions(
  tx: Transaction,
  event: { id: string; title: string; description: RichTextDocument | null; previous?: RichTextDocument | null },
  { actorId, readers }: { actorId: string; readers: string[] }
) {
  const { id, title, description, previous = null } = event
  const mentioned = newlyMentioned(readers, actorId, description, previous)
  await queueMentions(tx, mentioned, { kind: "events.changed", title, href: eventPath(id) })
  return mentioned
}

/** Name the Event when only one changed, so that open pages for other Events aren't read again. */
export function queueEventRefresh(tx: Transaction, recipients: string[], eventId?: string) {
  return queueActivity(tx, recipients, { kind: "events.changed", eventId })
}

const REGISTRATIONS_REFRESH_DELAY_MS = 2_000

/** Many may sign up at once, so each reader gets at most one refresh per delay. */
export async function queueRegistrationsRefresh(tx: Transaction, eventId: string) {
  const readers = await eventRefreshRecipients(tx, eq(event.id, eventId))
  const change = { kind: "events.registrations.changed", eventId } as const
  await queueCoalescedActivity(tx, readers, change, REGISTRATIONS_REFRESH_DELAY_MS)
}

export async function refreshEventsAfterVoiceChange(
  tx: Transaction,
  { userId, changed }: { userId: string; changed: VoiceDivision[] }
) {
  if (!getEnv().REDIS_URL || changed.length === 0) return
  const matchingTarget = tx
    .select({ id: eventTarget.id })
    .from(eventTarget)
    .where(and(eq(eventTarget.eventId, event.id), inArray(sql`${eventTarget.voiceCapability}::voice`, changed)))
  const recipients = await eventRefreshRecipients(tx, exists(matchingTarget))
  await queueEventRefresh(tx, [...recipients, userId])
}
