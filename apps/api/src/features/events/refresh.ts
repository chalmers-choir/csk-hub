import { stockholmDate } from "@csk-hub/shared/core/dates"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { and, eq, exists, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm"
import { evaluatePermission } from "@/core/authz/policy-registry"
import { getEnv } from "@/core/config/env"
import type { Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventTarget } from "@/core/db/schema/events"
import { queueActivity } from "@/core/realtime/outbox"
import { getGroupAuthorizationFacts, listMembershipsOnDate } from "@/features/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { listVoiceCapabilitiesByUser, lockVoiceCapabilityAudience } from "@/features/voice"
import { eventGroupContext, targetFacts } from "./access"

export async function eventRefreshRecipients(tx: Transaction, selection: SQL) {
  if (!getEnv().REDIS_URL) return []
  const events = await tx
    .select({
      id: event.id,
      startsAt: event.startsAt,
      status: event.status,
      organiserGroupId: event.organiserGroupId,
      type: event.type,
      seriesId: event.seriesId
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
        groupId: eventTarget.groupId,
        voiceFamily: eventTarget.voiceFamily,
        voiceCapability: eventTarget.voiceCapability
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
  if (events.some(({ id }) => !targets.has(id))) return activeUsers.map(({ id }) => id)

  const hasCapabilities = [...targets.values()].some((rules) => rules.some(({ voiceCapability }) => voiceCapability))
  if (hasCapabilities) await lockVoiceCapabilityAudience(tx, "shared")
  const capabilities = hasCapabilities
    ? await listVoiceCapabilitiesByUser(
        tx,
        activeUsers.map(({ id }) => id)
      )
    : undefined
  const facts = await getGroupAuthorizationFacts(tx)
  const appointmentsByUser = Map.groupBy(facts.positionAppointments, ({ userId }) => userId)
  const groupsByUser = Map.groupBy(facts.memberships, ({ userId }) => userId)
  const eventsByDay = Map.groupBy(events, ({ startsAt }) => stockholmDate(startsAt))
  const recipients = new Set<string>()
  const now = new Date()
  for (const [day, dailyEvents] of eventsByDay) {
    const memberships = Map.groupBy(
      await listMembershipsOnDate(tx, { date: day, groupIds: null }),
      ({ userId }) => userId
    )
    for (const row of dailyEvents) {
      const audienceTargets = targetFacts(facts, targets.get(row.id) ?? [])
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
          audienceMemberships: memberships.get(id) ?? [],
          voiceCapabilities: capabilities?.get(id),
          now
        }
        if (evaluatePermission(actor, { action: "event.view", context })) recipients.add(id)
      }
    }
  }
  return [...recipients]
}

export function queueEventRefresh(tx: Transaction, recipients: string[]) {
  return queueActivity(tx, recipients, { kind: "events.changed" })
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
