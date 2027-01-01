import { stockholmDate } from "@csk-hub/shared/core/dates"
import { collectsResponses, type ParticipationMode, type RsvpAnswer } from "@csk-hub/shared/features/events/model"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq, isNull, or } from "drizzle-orm"
import type { AudienceTarget } from "@/core/authz/audience-target"
import { type AudienceMembership, inAudience } from "@/core/authz/event-audience"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { absenceReason, event, eventResponse, eventTarget } from "@/core/db/schema/events"
import { listGroupNames, listMembershipsOfUser, listMembershipsOnDate } from "@/features/org-structure"
import { listVoiceCapabilities, listVoiceCapabilitiesByUser } from "@/features/voice"
import { optionalText, RuleViolation, runEventCommand } from "./operation"

/** A comment goes with any answer; a reason only with No. */
export type ResponseInput = {
  answer: RsvpAnswer
  comment?: string | null
  absenceReasonId?: string | null
  reasonText?: string | null
}

/**
 * A Response is replaced but never removed. Late answers are accepted and reported as late.
 */
export function respondToEvent(
  database: Database,
  {
    userId,
    eventId,
    response: input,
    now = new Date()
  }: { userId: string; eventId: string; response: ResponseInput; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    // A concurrent capability edit must not invalidate the response eligibility check.
    const [reader] = await tx.select({ banned: user.banned }).from(user).where(eq(user.id, userId)).for("share")
    if (!reader || reader.banned) throw new RuleViolation("not-in-audience")
    const [row] = await tx
      .select({
        status: event.status,
        participationMode: event.participationMode,
        startsAt: event.startsAt,
        respondBy: event.respondBy
      })
      .from(event)
      .where(eq(event.id, eventId))
      .for("share")
    if (!row) throw new RuleViolation("event-not-found")
    const targets = await audienceTargets(tx, eventId)
    const memberships = await listMembershipsOfUser(tx, { userId: userId, from: stockholmDate(row.startsAt) })
    const voiceCapabilities = await listVoiceCapabilities(tx, userId)
    if (!inAudience(memberships, { startsAt: row.startsAt, targets }, now, voiceCapabilities))
      throw new RuleViolation("not-in-audience")
    if (row.status !== "Published" || !collectsResponses(row.participationMode)) {
      throw new RuleViolation("responses-closed")
    }
    // After the start, what happened is Attendance, not a Response.
    if (now >= row.startsAt) throw new RuleViolation("event-started")

    const values = await responseValues(tx, userId, eventId, row.participationMode, input)
    await tx
      .insert(eventResponse)
      .values({ eventId, userId, ...values, respondedAt: now })
      .onConflictDoUpdate({
        target: [eventResponse.eventId, eventResponse.userId],
        set: { ...values, respondedAt: now }
      })
    return { late: row.respondBy !== null && now > row.respondBy }
  })
}

async function responseValues(
  tx: Transaction,
  userId: string,
  eventId: string,
  mode: ParticipationMode,
  input: ResponseInput
) {
  const comment = optionalText(input.comment)
  const reasonText = optionalText(input.reasonText)
  const absenceReasonId = input.absenceReasonId || null
  if (input.answer !== "No" && (absenceReasonId || reasonText)) throw new RuleViolation("reason-only-with-no")
  if (absenceReasonId && reasonText) throw new RuleViolation("absence-reason-conflict")
  if (mode === "ResponseRequiredStrict") {
    if (input.answer === "Maybe") throw new RuleViolation("maybe-not-allowed")
    if (input.answer === "No" && !absenceReasonId && !reasonText) throw new RuleViolation("absence-reason-required")
  }
  if (absenceReasonId) await requirePickableReason(tx, absenceReasonId, userId, eventId)
  return { answer: input.answer, comment, absenceReasonId, reasonText }
}

/** An active reason, or the archived one the User's Response already has, so keeping it is no change. */
async function requirePickableReason(tx: Transaction, reasonId: string, userId: string, eventId: string) {
  const [reason] = await tx
    .select({ active: absenceReason.active })
    .from(absenceReason)
    .where(eq(absenceReason.id, reasonId))
    .for("share")
  if (!reason) throw new RuleViolation("absence-reason-not-found")
  if (reason.active) return
  const [kept] = await tx
    .select({ id: eventResponse.id })
    .from(eventResponse)
    .where(
      and(
        eq(eventResponse.eventId, eventId),
        eq(eventResponse.userId, userId),
        eq(eventResponse.absenceReasonId, reasonId)
      )
    )
  if (!kept) throw new RuleViolation("absence-reason-archived")
}

/** Labels are unique among active reasons. */
export function createAbsenceReason(database: Database, input: { label: string }) {
  return runEventCommand(database, async (tx) => {
    const [created] = await tx
      .insert(absenceReason)
      .values({ label: input.label.trim() })
      .returning({ id: absenceReason.id })
    if (!created) throw new Error("Absence reason creation did not return a record.")
    return created
  })
}

export function renameAbsenceReason(database: Database, input: { reasonId: string; label: string }) {
  return runEventCommand(database, async (tx) => {
    await requireActiveReason(tx, input.reasonId)
    await tx.update(absenceReason).set({ label: input.label.trim() }).where(eq(absenceReason.id, input.reasonId))
  })
}

/** Responses that use an archived reason keep it. */
export function archiveAbsenceReason(database: Database, reasonId: string) {
  return runEventCommand(database, async (tx) => {
    await requireActiveReason(tx, reasonId)
    await tx.update(absenceReason).set({ active: false }).where(eq(absenceReason.id, reasonId))
  })
}

async function requireActiveReason(tx: Transaction, reasonId: string) {
  const [row] = await tx
    .select({ active: absenceReason.active })
    .from(absenceReason)
    .where(eq(absenceReason.id, reasonId))
    .for("update")
  if (!row) throw new RuleViolation("absence-reason-not-found")
  if (!row.active) throw new RuleViolation("absence-reason-archived")
}

/**
 * Every Response to an Event, with its User's name and its preset reason's label, by name. Comments
 * and reasons are for the User and those who manage the Event: reads for the Audience must drop them.
 */
export function listResponses(database: Database, eventId: string) {
  return database
    .select({
      userId: eventResponse.userId,
      // Null after Erasure.
      name: user.name,
      answer: eventResponse.answer,
      comment: eventResponse.comment,
      absenceReasonId: eventResponse.absenceReasonId,
      reasonLabel: absenceReason.label,
      reasonText: eventResponse.reasonText,
      respondedAt: eventResponse.respondedAt
    })
    .from(eventResponse)
    .leftJoin(user, eq(user.id, eventResponse.userId))
    .leftJoin(absenceReason, eq(absenceReason.id, eventResponse.absenceReasonId))
    .where(eq(eventResponse.eventId, eventId))
    .orderBy(asc(user.name), asc(eventResponse.id))
}

export function listPickableAbsenceReasons(database: Database, keptId: string | null) {
  return database
    .select({ id: absenceReason.id, label: absenceReason.label })
    .from(absenceReason)
    .where(or(eq(absenceReason.active, true), keptId ? eq(absenceReason.id, keptId) : undefined))
    .orderBy(asc(absenceReason.label))
}

/**
 * The active Users in an Event's Audience, by the rule `inAudience` applies to one User. Deactivated
 * Users are left out: they can no longer answer.
 */
export async function listActiveAudience(
  database: Database,
  eventRow: { id: string; startsAt: Date },
  now: Date = new Date()
) {
  const targets = await audienceTargets(database, eventRow.id)
  // shortcut: reads every active User; fine at CSK's size, narrow by Membership if it grows.
  const users = await database
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(or(isNull(user.banned), eq(user.banned, false)))
  // No Targets: everyone in CSK, Membership or not.
  if (targets.length === 0) return users

  const groupIds = targets.some(({ groupId }) => groupId === null)
    ? null
    : targets.map(({ groupId }) => groupId as string)
  const byUser = new Map<string, AudienceMembership[]>()
  const memberships = await listMembershipsOnDate(database, { date: stockholmDate(eventRow.startsAt), groupIds })
  for (const { userId, ...membership } of memberships) {
    byUser.set(userId, [...(byUser.get(userId) ?? []), membership])
  }
  const audienceEvent = { startsAt: eventRow.startsAt, targets }
  const capabilities = await listVoiceCapabilitiesByUser(
    database,
    users.map(({ id }) => id)
  )
  return users.filter(({ id }) => inAudience(byUser.get(id) ?? [], audienceEvent, now, capabilities.get(id)))
}

async function audienceTargets(database: Database, eventId: string): Promise<AudienceTarget[]> {
  const rows = await database
    .select({
      groupId: eventTarget.groupId,
      voiceFamily: eventTarget.voiceFamily,
      voiceCapability: eventTarget.voiceCapability
    })
    .from(eventTarget)
    .where(eq(eventTarget.eventId, eventId))
  const groups = await listGroupNames(
    database,
    rows.flatMap(({ groupId }) => (groupId ? [groupId] : []))
  )
  return rows.map(({ groupId, voiceFamily, voiceCapability }) => ({
    groupId,
    groupType: groups.find(({ id }) => id === groupId)?.type ?? null,
    voiceFamily: voiceFamily as VoiceFamily | null,
    voiceCapability
  }))
}
