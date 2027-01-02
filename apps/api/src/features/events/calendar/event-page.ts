import { stockholmDate } from "@csk-hub/shared/core/dates"
import { collectsRegistrations, collectsResponses, type EventStatus } from "@csk-hub/shared/features/events/model"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { Voice } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq, isNull } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { z } from "zod"
import { hasAttendance } from "@/core/authz/attendance-policies"
import { inAudience, isOpenTo } from "@/core/authz/event-audience"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { EventViewAttributes } from "@/core/authz/model"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventDetail, eventResponse, gig, location, rehearsal, socialEvent } from "@/core/db/schema/events"
import {
  getAudienceMember,
  getGroupAuthorizationFacts,
  listGroupLabelParts,
  listMembershipsOnDate
} from "@/features/org-structure"
import { type EventsAccess, eventGroupContext, type GroupFacts, readEvents } from "../access"
import { attendanceRoster, ownAttendance } from "../attendance"
import { getRegistrationForReader } from "../registrations/event-page"
import { holdsPlace } from "../registrations/places"
import { listPickableAbsenceReasons, listResponses } from "../responses"
import { rehearsalKindOf, rehearsedChoir, targetsOf } from "./targets"

/** Admins may open any Event that is not a Draft. */
type EventPageViewer = { userId: string; isAdmin: boolean }

const eventIdSchema = z.uuid()
const leader = alias(user, "leader")
const creator = alias(user, "creator")
const responsible = alias(user, "responsible")

/** The caller's view of one Event, or null when it is missing or hidden from them. */
export async function getCurrentEventPage(access: EventsAccess, { eventId, now }: { eventId: string; now: Date }) {
  return readEvents(access, (tx, { actor, facts }) => getEventPage(tx, eventId, actor, now, facts))
}

/**
 * One Event as its readers see it, or null when the viewer may not see it: `eventId` names no
 * Event, it is a Draft, or it is not open to the viewer, who neither manages it nor holds a place. The caller answers
 * every null the same way, so a hidden Event cannot be told from a missing one. A Gig's external
 * contact is personal data for organisers only and is never read here.
 */
export async function getEventPage(
  database: Database,
  eventId: string,
  viewer: EventPageViewer,
  now: Date,
  facts: GroupFacts
) {
  // Ids arrive from the address, so anything may.
  if (!eventIdSchema.safeParse(eventId).success) return null
  const row = await readEvent(database, eventId)
  if (!row || row.status === "Draft") return null

  const context = await eventViewFacts(database, row, viewer, now, facts)
  const { targets, member } = context
  if (!evaluatePermission(viewer, { action: "event.view", context })) return null

  const canManage = evaluatePermission(viewer, { action: "event.manage", context })
  const mayTakePart = context.holdsPlace || isOpenTo(member, { ...row, targets }, now)
  const takesResponses = collectsResponses(row.participationMode)
  const organiser = await listGroupLabelParts(database, row.organiserGroupId ? [row.organiserGroupId] : [])

  async function attendance() {
    const recorded = hasAttendance(row, now)
    const own = recorded ? await ownAttendance(database, row.id, viewer.userId) : null
    const canSelfReport = evaluatePermission(viewer, {
      action: "attendance.reportOwn",
      context: { event: row, targets, member, holdsPlace: context.holdsPlace, ownRecord: own, now }
    })
    const canManageAttendance =
      recorded && (canManage || (await attendanceRoster(database, { ...row, targets }, viewer, context, now)) !== null)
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
    organiserName: row.organiserName,
    details: await listDetails(database, row.id),
    // Each is set only on its own type: a Rehearsal's leader, a Gig's responsible User, a Social's cost.
    leaderName: row.type === "Rehearsal" ? row.leaderName : null,
    responsibleName: row.type === "Gig" ? row.responsibleName : null,
    costInfo: row.type === "Social" ? row.costInfo : null,
    audienceAll: row.audienceAll,
    audienceMembership: row.audienceMembership,
    targets: targets.map(({ groupId: _groupId, groupType: _groupType, ...target }) => target),
    responses: takesResponses
      ? await responsesForReader(database, row, viewer.userId, {
          mayTakePart,
          // Who comes to a Rehearsal stays among those it is for, also when everyone may see the Event.
          seesAttending: row.type !== "Rehearsal" || canManage || inAudience(member, { ...row, targets }, now),
          choirId: rehearsedChoir(row, targets)?.groupId ?? null,
          now
        })
      : null,
    registration: collectsRegistrations(row.participationMode)
      ? await getRegistrationForReader(database, row, {
          userId: viewer.userId,
          mayTakePart,
          now
        })
      : null
  }
}

export async function eventDiscussionFacts(
  tx: Transaction,
  viewer: EventPageViewer,
  eventId: string,
  mode: "read" | "write"
) {
  const query = tx
    .select({
      id: event.id,
      organiserGroupId: event.organiserGroupId,
      createdBy: event.createdBy,
      status: event.status,
      type: event.type,
      seriesId: event.seriesId,
      startsAt: event.startsAt,
      audienceAll: event.audienceAll,
      audienceMembership: event.audienceMembership,
      visibility: event.visibility
    })
    .from(event)
    .where(eq(event.id, eventId))
  const [row] = await (mode === "write" ? query.for("share") : query)
  if (!row) return null
  return eventViewFacts(tx, row, viewer, new Date(), await getGroupAuthorizationFacts(tx, viewer.userId))
}

async function eventViewFacts(
  database: Database,
  row: EventViewAttributes,
  viewer: EventPageViewer,
  now: Date,
  facts: GroupFacts
) {
  const targets = (await targetsOf(database, [row.id])).get(row.id) ?? []
  const member = await getAudienceMember(database, {
    userId: viewer.userId,
    from: stockholmDate(row.startsAt)
  })
  return {
    ...eventGroupContext(facts, row.organiserGroupId),
    event: row,
    targets,
    member,
    holdsPlace: await holdsPlace(database, { eventId: row.id, userId: viewer.userId }),
    now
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
      audienceMembership: event.audienceMembership,
      visibility: event.visibility,
      audienceAll: event.audienceAll,
      registrationCapacity: event.registrationCapacity,
      seriesId: event.seriesId,
      locationText: event.locationText,
      locationName: location.name,
      locationAddress: location.address,
      locationMapUrl: location.mapUrl,
      organiserGroupId: event.organiserGroupId,
      createdBy: event.createdBy,
      organiserName: creator.name,
      leaderName: leader.name,
      responsibleName: responsible.name,
      costInfo: socialEvent.costInfo
    })
    .from(event)
    .leftJoin(location, eq(location.id, event.locationId))
    .leftJoin(rehearsal, eq(rehearsal.eventId, event.id))
    .leftJoin(creator, and(isNull(event.organiserGroupId), eq(creator.id, event.createdBy)))
    .leftJoin(leader, eq(leader.id, rehearsal.leaderUserId))
    .leftJoin(gig, eq(gig.eventId, event.id))
    .leftJoin(responsible, eq(responsible.id, gig.responsibleUserId))
    .leftJoin(socialEvent, eq(socialEvent.eventId, event.id))
    .where(eq(event.id, eventId))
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
 * The viewer may answer while the Event is Published and has not started, if it is open
 * to them; an organiser it isn't open to may only look.
 */
async function responsesForReader(
  database: Database,
  row: EventRow,
  viewerId: string,
  viewer: { mayTakePart: boolean; seesAttending: boolean; choirId: string | null; now: Date }
) {
  const { mayTakePart, seesAttending, choirId, now } = viewer
  const responses = await listResponses(database, row.id)
  const own = responses.find(({ userId }) => userId === viewerId) ?? null
  const voices = choirId
    ? await voicesInChoir(database, choirId, stockholmDate(row.startsAt))
    : new Map<string, Voice>()

  return {
    mode: row.participationMode,
    respondBy: row.respondBy,
    canRespond: mayTakePart && row.status === "Published" && now < row.startsAt,
    own: own && {
      answer: own.answer,
      comment: own.comment,
      absenceReasonId: own.absenceReasonId,
      reasonText: own.reasonText,
      respondedAt: own.respondedAt,
      late: row.respondBy !== null && own.respondedAt > row.respondBy
    },
    reasons: await listPickableAbsenceReasons(database, own?.absenceReasonId ?? null),
    summary: seesAttending
      ? {
          groupByVoice: choirId !== null,
          attending: responses.flatMap(({ answer, name, userId }) =>
            answer === "Yes" && name ? [{ name, voice: userId ? (voices.get(userId) ?? null) : null }] : []
          )
        }
      : null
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
