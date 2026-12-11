import {
  byPresentValue,
  collectsRegistrations,
  collectsResponses,
  type EventStatus,
  type EventType,
  type ParticipationMode,
  type RehearsalKind,
  type RsvpAnswer,
  rehearsalKind,
  stockholmDate
} from "@csk-hub/shared/features/events/model"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, eq, gt, inArray, ne } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { z } from "zod"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventDetail,
  eventResponse,
  eventTarget,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import {
  type GroupLabelParts,
  getGroupAuthorizationFacts,
  listGroupLabelParts,
  listMembershipsOfUser,
  lockGroupAuthorizationFacts
} from "@/features/org-structure"
import { type EventsAccess, eventGroupContext } from "../access"
import { type AudienceTarget, inAudience } from "../audience"
import { listRegistrationQuestions } from "../registration-form"
import { getOwnRegistration, registrationCounts, registrationOpen } from "../registrations"
import { listActiveAudience, listPickableAbsenceReasons, listResponses } from "../responses"

/** `group` holds the parts a client names the Target group by. */
export type CalendarTarget = AudienceTarget & { group: GroupLabelParts | null }

export type UpcomingEvent = {
  id: string
  title: string
  type: EventType
  /** Set exactly on a Rehearsal: how it is labelled instead of its type. */
  rehearsalKind: RehearsalKind | null
  status: Extract<EventStatus, "Published" | "Cancelled">
  startsAt: Date
  endsAt: Date
  allDay: boolean
  /** The Event's own location text when set, otherwise its Location's name. */
  location: string | null
  /** Set exactly on a Published Event that collects Responses: the User's answer, null before one. */
  response: { answer: RsvpAnswer | null; respondBy: Date | null } | null
}

export type UpcomingEvents = { events: UpcomingEvent[] }

/**
 * The Events a User is in the Audience of that have not ended by `now`, ongoing ones included,
 * soonest first. Only Published and Cancelled Events: a Draft never appears. The Audience is
 * computed from each Event's Targets and the User's Memberships on the Event's start date.
 */
export async function listUpcomingEventsForUser(
  database: Database,
  userId: string,
  now: Date,
  isAdmin = false
): Promise<UpcomingEvents> {
  const rows = await database
    .select({
      id: event.id,
      title: event.title,
      type: event.type,
      status: event.status,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      allDay: event.allDay,
      organiserGroupId: event.organiserGroupId,
      seriesId: event.seriesId,
      locationText: event.locationText,
      locationName: location.name,
      participationMode: event.participationMode,
      respondBy: event.respondBy,
      answer: eventResponse.answer
    })
    .from(event)
    .leftJoin(location, eq(location.id, event.locationId))
    .leftJoin(eventResponse, and(eq(eventResponse.eventId, event.id), eq(eventResponse.userId, userId)))
    .where(and(ne(event.status, "Draft"), gt(event.endsAt, now)))
    .orderBy(asc(event.startsAt), asc(event.title), asc(event.id))
    .for("share", { of: event })

  const today = stockholmDate(now)
  // An ongoing Event counts the Memberships of the day it started.
  const earliest = rows.reduce((from, row) => minDate(from, stockholmDate(row.startsAt)), today)
  const targets = await targetsOf(
    database,
    rows.map(({ id }) => id)
  )
  const memberships = await listMembershipsOfUser(database, { userId: userId, from: earliest })

  const facts = await getGroupAuthorizationFacts(database, userId)
  const events = rows.flatMap((row) => {
    const eventTargets = targets.get(row.id) ?? []
    if (
      !evaluatePermission(
        { userId, isAdmin },
        {
          action: "event.view",
          context: {
            ...eventGroupContext(facts, row.organiserGroupId),
            event: row,
            targets: eventTargets,
            audienceMemberships: memberships,
            now
          }
        }
      )
    )
      return []
    return [
      {
        id: row.id,
        title: row.title,
        type: row.type,
        rehearsalKind:
          row.type === "Rehearsal" ? rehearsalKind({ seriesId: row.seriesId, targets: eventTargets }) : null,
        status: row.status as UpcomingEvent["status"],
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        allDay: row.allDay,
        location: row.locationText ?? row.locationName,
        response:
          row.status === "Published" && collectsResponses(row.participationMode)
            ? { answer: row.answer, respondBy: row.respondBy }
            : null
      }
    ]
  })
  return { events }
}

/** Admins may open any Event that is not a Draft. */
export type EventPageViewer = { userId: string; isAdmin: boolean }

export type EventPage = NonNullable<Awaited<ReturnType<typeof getEventPage>>>

const eventIdSchema = z.uuid()

const leader = alias(user, "leader")
const responsible = alias(user, "responsible")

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
  if (!row || row.status === "Draft") return null

  const targetsByEvent = await targetsOf(database, [row.id])
  const organiser = await listGroupLabelParts(database, row.organiserGroupId ? [row.organiserGroupId] : [])
  const targets = targetsByEvent.get(row.id) ?? []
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
  const canManage = evaluatePermission(viewer, { action: "event.read", context })

  const details = await database
    .select({ label: eventDetail.label, value: eventDetail.value })
    .from(eventDetail)
    .where(eq(eventDetail.eventId, row.id))
    .orderBy(asc(eventDetail.sortOrder), asc(eventDetail.id))

  return {
    canManage,
    id: row.id,
    title: row.title,
    type: row.type,
    rehearsalKind: row.type === "Rehearsal" ? rehearsalKind({ seriesId: row.seriesId, targets }) : null,
    status: row.status as UpcomingEvent["status"],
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
    details,
    // Each is set only on its own type: a Rehearsal's leader, a Gig's responsible User, a Social's cost.
    leaderName: row.type === "Rehearsal" ? row.leaderName : null,
    responsibleName: row.type === "Gig" ? row.responsibleName : null,
    costInfo: row.type === "Social" ? row.costInfo : null,
    targets: targets.map(({ group, voiceFamily }) => ({ group, voiceFamily })),
    responses: collectsResponses(row.participationMode)
      ? await responsesForAudience(database, row, viewer.userId, {
          inAudience: inAudience(memberships, { ...row, targets }, now),
          // Who comes to a Rehearsal is for those who run it; other Events show it to their Audience.
          seesAnswers: row.type !== "Rehearsal" || canManage,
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
  const counts = await registrationCounts(database, row.id)
  const own = await getOwnRegistration(database, { eventId: row.id, userId: viewerId })
  const active = own !== null && own.status !== "Withdrawn"
  return {
    respondBy: row.respondBy,
    capacity: row.registrationCapacity,
    placesLeft: row.registrationCapacity === null ? null : Math.max(0, row.registrationCapacity - counts.confirmed),
    waitlisted: counts.waitlisted,
    canRegister: inAudience && registrationOpen(row, now),
    canWithdraw: active && row.status === "Published" && now < row.startsAt,
    questions,
    own
  }
}

/**
 * Never carries others' comments or reasons. The summary is null for a viewer who may not see it.
 * The viewer may answer while the Event is Published and has not started, if they are in its
 * Audience; an organiser outside it may only look.
 */
async function responsesForAudience(
  database: Database,
  row: {
    id: string
    status: EventStatus
    participationMode: ParticipationMode
    startsAt: Date
    respondBy: Date | null
  },
  viewerId: string,
  viewer: { inAudience: boolean; seesAnswers: boolean; now: Date }
) {
  const { now } = viewer
  const [responses, audience] = await Promise.all([
    listResponses(database, row.id),
    viewer.seesAnswers ? listActiveAudience(database, row, now) : []
  ])
  const own = responses.find(({ userId }) => userId === viewerId) ?? null
  const answered = new Set(responses.map(({ userId }) => userId))
  const names = (answer: RsvpAnswer) =>
    responses.flatMap((response) => (response.answer === answer && response.name ? [response.name] : []))
  return {
    mode: row.participationMode,
    respondBy: row.respondBy,
    canRespond: viewer.inAudience && row.status === "Published" && now < row.startsAt,
    own: own && {
      answer: own.answer,
      comment: own.comment,
      absenceReasonId: own.absenceReasonId,
      reasonText: own.reasonText,
      respondedAt: own.respondedAt,
      late: row.respondBy !== null && own.respondedAt > row.respondBy
    },
    reasons: await listPickableAbsenceReasons(database, own?.absenceReasonId ?? null),
    summary: viewer.seesAnswers
      ? {
          byAnswer: { Yes: names("Yes"), No: names("No"), Maybe: names("Maybe") },
          notAnswered: audience.filter(({ id }) => !answered.has(id)).length
        }
      : null
  }
}

async function targetsOf(database: Database, eventIds: string[]) {
  const byEvent = new Map<string, CalendarTarget[]>()
  if (eventIds.length === 0) return byEvent
  const rows = await database
    .select({ eventId: eventTarget.eventId, groupId: eventTarget.groupId, voiceFamily: eventTarget.voiceFamily })
    .from(eventTarget)
    .where(inArray(eventTarget.eventId, eventIds))
  // Through org-structure, which alone reads its tables.
  const groups = await listGroupLabelParts(database, [
    ...new Set(rows.flatMap(({ groupId }) => (groupId ? [groupId] : [])))
  ])
  // Clients order the Targets by their own labels; only the voice families need an order here.
  const targets = rows
    .map(({ eventId, groupId, voiceFamily }) => {
      const found = groupId ? groups.get(groupId) : undefined
      return {
        eventId,
        groupId,
        groupType: found?.type ?? null,
        group: found ?? null,
        voiceFamily: voiceFamily as VoiceFamily | null
      }
    })
    .sort((a, b) => byPresentValue(a.voiceFamily, b.voiceFamily))
  for (const { eventId, ...target } of targets) {
    const list = byEvent.get(eventId) ?? []
    list.push(target)
    byEvent.set(eventId, list)
  }
  return byEvent
}

function minDate(a: string, b: string) {
  return a < b ? a : b
}

/** Protected calendar collection: derive fresh active identity instead of accepting browser claims. */
export async function listCurrentUpcomingEvents({ database, authorize }: EventsAccess, now: Date) {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds: [] })
    return listUpcomingEventsForUser(tx, actor.userId, now, actor.isAdmin)
  })
}

/** Protected calendar detail; hidden resources map to null without exposing authz diagnostics. */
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
