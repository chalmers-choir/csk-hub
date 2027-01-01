import { stockholmDate } from "@csk-hub/shared/core/dates"
import { collectsRegistrations, collectsResponses, type EventStatus } from "@csk-hub/shared/features/events/model"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { asc, eq } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { z } from "zod"
import { hasAttendance } from "@/core/authz/attendance-policies"
import { inAudience } from "@/core/authz/event-audience"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventDetail, eventResponse, gig, location, rehearsal, socialEvent } from "@/core/db/schema/events"
import {
  getGroupAuthorizationFacts,
  listGroupLabelParts,
  listMembershipsOfUser,
  listMembershipsOnDate,
  lockGroupAuthorizationFacts
} from "@/features/org-structure"
import { type EventsAccess, eventGroupContext } from "../access"
import { attendanceRoster, ownAttendance } from "../attendance"
import { listRegistrationQuestions } from "../registration-form"
import { countConfirmed, eligibleRegistrationQueue, getOwnRegistration, registrationOpen } from "../registrations"
import { listPickableAbsenceReasons, listResponses } from "../responses"
import { rehearsalKindOf, rehearsedChoir, targetsOf } from "./targets"

/** Admins may open any Event that is not a Draft. */
type EventPageViewer = { userId: string; isAdmin: boolean }

const eventIdSchema = z.uuid()
const leader = alias(user, "leader")
const responsible = alias(user, "responsible")

/** The caller's view of one Event, or null when it is missing or hidden from them. */
export async function getCurrentEventPage(
  { database, authorize }: EventsAccess,
  { eventId, now }: { eventId: string; now: Date }
) {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds: [] })
    return getEventPage(tx, eventId, actor, now)
  })
}

/**
 * One Event as its Audience reads it, or null when the viewer may not see it: `eventId` names no
 * Event, it is a Draft, or the viewer is outside its Audience and not an Admin. The caller answers
 * every null the same way, so a hidden Event cannot be told from a missing one. A Gig's external
 * contact is personal data for organisers only and is never read here.
 */
export async function getEventPage(
  database: Database,
  eventId: string,
  viewer: EventPageViewer,
  now: Date = new Date()
) {
  // Ids arrive from the address, so anything may.
  if (!eventIdSchema.safeParse(eventId).success) return null
  const row = await readEvent(database, eventId)
  if (!row || row.status === "Draft") return null

  const targets = (await targetsOf(database, [row.id])).get(row.id) ?? []
  const memberships = await listMembershipsOfUser(database, {
    userId: viewer.userId,
    from: stockholmDate(row.startsAt)
  })
  const facts = await getGroupAuthorizationFacts(database, viewer.userId)
  const context = {
    ...eventGroupContext(facts, row.organiserGroupId),
    event: row,
    targets,
    audienceMemberships: memberships,
    now
  }
  if (!evaluatePermission(viewer, { action: "event.view", context })) return null

  const canManage = evaluatePermission(viewer, { action: "event.manage", context })
  const takesResponses = collectsResponses(row.participationMode)
  const organiser = await listGroupLabelParts(database, row.organiserGroupId ? [row.organiserGroupId] : [])

  async function attendance() {
    const recorded = hasAttendance(row, now)
    const own = recorded ? await ownAttendance(database, row.id, viewer.userId) : null
    const canSelfReport = evaluatePermission(viewer, {
      action: "attendance.reportOwn",
      context: { event: row, targets, memberships, ownRecord: own, now }
    })
    const canManageAttendance =
      recorded && (canManage || (await attendanceRoster(database, { ...row, targets }, viewer, facts, now)) !== null)
    if (!own && !canSelfReport && !canManageAttendance) return null

    return {
      own: own ? { status: own.status, selfReported: own.recordedBy === viewer.userId } : null,
      canSelfReport,
      canManage: canManageAttendance
    }
  }

  return {
    canManage,
    attendance: await attendance(),
    canViewResponses: canManage && (takesResponses || (await hasResponses(database, row.id))),
    id: row.id,
    title: row.title,
    type: row.type,
    rehearsalKind: rehearsalKindOf(row, targets),
    status: row.status as Exclude<EventStatus, "Draft">,
    description: row.description as RichTextDocument | null,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    allDay: row.allDay,
    callTime: row.callTime,
    locationText: row.locationText,
    location: row.locationName
      ? { name: row.locationName, address: row.locationAddress, mapUrl: row.locationMapUrl }
      : null,
    organiserGroup: row.organiserGroupId ? (organiser.get(row.organiserGroupId) ?? null) : null,
    details: await listDetails(database, row.id),
    // Each is set only on its own type: a Rehearsal's leader, a Gig's responsible User, a Social's cost.
    leaderName: row.type === "Rehearsal" ? row.leaderName : null,
    responsibleName: row.type === "Gig" ? row.responsibleName : null,
    costInfo: row.type === "Social" ? row.costInfo : null,
    targets: targets.map(({ group, voiceFamily }) => ({ group, voiceFamily })),
    responses: takesResponses
      ? await responsesForAudience(database, row, viewer.userId, {
          inAudience: inAudience(memberships, { ...row, targets }, now),
          choirId: rehearsedChoir(row, targets)?.groupId ?? null,
          now
        })
      : null,
    registration: collectsRegistrations(row.participationMode)
      ? await registrationForAudience(database, row, viewer.userId, {
          inAudience: inAudience(memberships, { ...row, targets }, now),
          now
        })
      : null
  }
}

/**
 * The form, the headcount and the viewer's own Registration with their answers; never anyone
 * else's. The Audience may sign up while Registration is open, and withdraw until the start.
 */
async function registrationForAudience(
  database: Database,
  row: { id: string; status: EventStatus; startsAt: Date; respondBy: Date | null; registrationCapacity: number | null },
  viewerId: string,
  { inAudience, now }: { inAudience: boolean; now: Date }
) {
  // One at a time: a transaction runs its queries in turn.
  const questions = await listRegistrationQuestions(database, row.id)
  const confirmed = await countConfirmed(database, row.id)
  const waiting = await eligibleRegistrationQueue(database, row, now)
  const own = await getOwnRegistration(database, { eventId: row.id, userId: viewerId, waiting })
  const active = own !== null && own.status !== "Withdrawn"
  return {
    respondBy: row.respondBy,
    capacity: row.registrationCapacity,
    placesLeft: row.registrationCapacity === null ? null : Math.max(0, row.registrationCapacity - confirmed),
    waitlisted: waiting.length,
    canRegister: inAudience && registrationOpen(row, now),
    canWithdraw: active && row.status === "Published" && now < row.startsAt,
    questions,
    own
  }
}

type EventRow = NonNullable<Awaited<ReturnType<typeof readEvent>>>

async function readEvent(database: Database, eventId: string) {
  const [row] = await database
    .select({
      id: event.id,
      title: event.title,
      type: event.type,
      status: event.status,
      description: event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      allDay: event.allDay,
      callTime: event.callTime,
      respondBy: event.respondBy,
      participationMode: event.participationMode,
      registrationCapacity: event.registrationCapacity,
      seriesId: event.seriesId,
      locationText: event.locationText,
      locationName: location.name,
      locationAddress: location.address,
      locationMapUrl: location.mapUrl,
      organiserGroupId: event.organiserGroupId,
      leaderName: leader.name,
      responsibleName: responsible.name,
      costInfo: socialEvent.costInfo
    })
    .from(event)
    .leftJoin(location, eq(location.id, event.locationId))
    .leftJoin(rehearsal, eq(rehearsal.eventId, event.id))
    .leftJoin(leader, eq(leader.id, rehearsal.leaderUserId))
    .leftJoin(gig, eq(gig.eventId, event.id))
    .leftJoin(responsible, eq(responsible.id, gig.responsibleUserId))
    .leftJoin(socialEvent, eq(socialEvent.eventId, event.id))
    .where(eq(event.id, eventId))
    .for("share", { of: event })
  return row
}

function listDetails(database: Database, eventId: string) {
  return database
    .select({ label: eventDetail.label, value: eventDetail.value })
    .from(eventDetail)
    .where(eq(eventDetail.eventId, eventId))
    .orderBy(asc(eventDetail.sortOrder), asc(eventDetail.id))
}

async function hasResponses(database: Database, eventId: string) {
  const [response] = await database
    .select({ id: eventResponse.id })
    .from(eventResponse)
    .where(eq(eventResponse.eventId, eventId))
    .limit(1)
  return response !== undefined
}

/**
 * Never carries others' comments or reasons; only attending names and, for a whole-choir rehearsal, voices.
 * The viewer may answer while the Event is Published and has not started, if they are in its
 * Audience; an organiser outside it may only look.
 */
async function responsesForAudience(
  database: Database,
  row: EventRow,
  viewerId: string,
  viewer: { inAudience: boolean; choirId: string | null; now: Date }
) {
  const { inAudience, choirId, now } = viewer
  const responses = await listResponses(database, row.id)
  const own = responses.find(({ userId }) => userId === viewerId) ?? null
  const voices = choirId
    ? await voicesInChoir(database, choirId, stockholmDate(row.startsAt))
    : new Map<string, Voice>()

  return {
    mode: row.participationMode,
    respondBy: row.respondBy,
    canRespond: inAudience && row.status === "Published" && now < row.startsAt,
    own: own && {
      answer: own.answer,
      comment: own.comment,
      absenceReasonId: own.absenceReasonId,
      reasonText: own.reasonText,
      respondedAt: own.respondedAt,
      late: row.respondBy !== null && own.respondedAt > row.respondBy
    },
    reasons: await listPickableAbsenceReasons(database, own?.absenceReasonId ?? null),
    summary: {
      groupByVoice: choirId !== null,
      attending: responses.flatMap(({ answer, name, userId }) =>
        answer === "Yes" && name ? [{ name, voice: userId ? (voices.get(userId) ?? null) : null }] : []
      )
    }
  }
}

/** Each singer's Voice in this Choir on that date, whatever they sing today or in another Choir. */
async function voicesInChoir(database: Database, choirId: string, date: string) {
  const voices = new Map<string, Voice>()
  const memberships = await listMembershipsOnDate(database, { date, groupIds: [choirId] })
  for (const membership of memberships) {
    if (membership.groupType === "section" && membership.choirId === choirId && membership.voice) {
      voices.set(membership.userId, membership.voice)
    }
  }
  return voices
}
