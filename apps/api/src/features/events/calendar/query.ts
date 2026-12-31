import { stockholmDate } from "@csk-hub/shared/core/dates"
import {
  byPresentValue,
  collectsResponses,
  type EventStatus,
  type EventType,
  type ParticipationMode,
  type RehearsalKind,
  type RsvpAnswer,
  rehearsalKind
} from "@csk-hub/shared/features/events/model"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { Voice, VoiceFamily } from "@csk-hub/shared/features/voice/model"
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"
import { z } from "zod"
import { hasAttendance, SELF_REPORT_DAYS } from "@/core/authz/attendance-policies"
import type { AudienceTarget } from "@/core/authz/audience-target"
import { inAudience } from "@/core/authz/event-audience"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import {
  event,
  eventAttendance,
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
  listMembershipsOnDate,
  lockGroupAuthorizationFacts
} from "@/features/org-structure"
import { type EventsAccess, eventGroupContext } from "../access"
import { attendanceRoster, ownAttendance } from "../attendance"
import { listPickableAbsenceReasons, listResponses } from "../responses"

/** `group` holds the parts a client names the Target group by. */
export type CalendarTarget = AudienceTarget & { group: GroupLabelParts | null }

export type UpcomingEvent = {
  id: string
  title: string
  type: EventType
  /** Set exactly on a Rehearsal: how it is labelled instead of its type. */
  rehearsalKind: RehearsalKind | null
  /** The choir name only when a rehearsal targets exactly one whole choir. */
  rehearsalChoir: string | null
  /** True when the Event actually targets this User, separate from management visibility. */
  inAudience: boolean
  status: Extract<EventStatus, "Published" | "Cancelled">
  startsAt: Date
  endsAt: Date
  allDay: boolean
  /** The Event's own location text when set, otherwise its Location's name. */
  location: string | null
  /** Set on Published Events taking Responses for their Audience: the User's answer, null before one. */
  response: { answer: RsvpAnswer | null; respondBy: Date | null } | null
}

export const CALENDAR_PAGE_SIZE = 20
type CalendarPeriod = "upcoming" | "recent"
const calendarCursorSchema = z.object({ startsAt: z.iso.datetime({ precision: 6 }), title: z.string(), id: z.uuid() })
type CalendarCursor = z.infer<typeof calendarCursorSchema>
type CalendarOptions = { limit?: number; after?: CalendarCursor | null; type?: EventType; scope?: "personal" | "all" }

export function decodeCalendarCursor(value: string): CalendarCursor | null {
  try {
    const [startsAt, title, id] = JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
    const parsed = calendarCursorSchema.safeParse({ startsAt, title, id })
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function encodeCalendarCursor({ startsAt, title, id }: CalendarCursor) {
  return Buffer.from(JSON.stringify([startsAt, title, id])).toString("base64url")
}

function afterCalendarCursor(when: CalendarPeriod, after: CalendarCursor) {
  const at = sql`${after.startsAt}::timestamptz`
  return or(
    when === "recent" ? sql`${event.startsAt} < ${at}` : sql`${event.startsAt} > ${at}`,
    and(
      sql`${event.startsAt} = ${at}`,
      or(gt(event.title, after.title), and(eq(event.title, after.title), gt(event.id, after.id)))
    )
  )
}

export type UpcomingEvents = { events: UpcomingEvent[]; pendingAttendance: UpcomingEvent[]; nextCursor: string | null }

/** Published and cancelled calendar events, with visibility evaluated at the event's start date. */
export async function listUpcomingEventsForUser(
  database: Database,
  userId: string,
  now: Date,
  isAdmin = false,
  when: CalendarPeriod = "upcoming",
  { limit, after, type, scope }: CalendarOptions = {}
): Promise<UpcomingEvents> {
  const facts = await getGroupAuthorizationFacts(database, userId)
  const today = stockholmDate(now)

  async function readCandidates(period: SQL | undefined, cursor: CalendarCursor | null | undefined, count?: number) {
    const selection = database
      .select({
        id: event.id,
        title: event.title,
        type: event.type,
        status: event.status,
        startsAt: event.startsAt,
        cursorDate: sql<string>`to_char(${event.startsAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        endsAt: event.endsAt,
        allDay: event.allDay,
        organiserGroupId: event.organiserGroupId,
        seriesId: event.seriesId,
        locationText: event.locationText,
        locationName: location.name,
        participationMode: event.participationMode,
        respondBy: event.respondBy,
        answer: eventResponse.answer,
        attendanceId: eventAttendance.id
      })
      .from(event)
      .leftJoin(location, eq(location.id, event.locationId))
      .leftJoin(eventResponse, and(eq(eventResponse.eventId, event.id), eq(eventResponse.userId, userId)))
      .leftJoin(eventAttendance, and(eq(eventAttendance.eventId, event.id), eq(eventAttendance.userId, userId)))
      .where(
        and(
          ne(event.status, "Draft"),
          type ? eq(event.type, type) : undefined,
          period,
          cursor ? afterCalendarCursor(when, cursor) : undefined
        )
      )
      .orderBy(when === "recent" ? desc(event.startsAt) : asc(event.startsAt), asc(event.title), asc(event.id))
      .for("share", { of: event })
    const rows = await (count === undefined ? selection : selection.limit(count))
    if (rows.length === 0) return { rows, visible: [] }

    const earliest = rows.reduce((from, row) => minDate(from, stockholmDate(row.startsAt)), today)
    const targets = await targetsOf(
      database,
      rows.map(({ id }) => id)
    )
    const memberships = await listMembershipsOfUser(database, { userId, from: earliest })
    const visible = rows.flatMap((row) => {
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
      const kind = row.type === "Rehearsal" ? rehearsalKind({ seriesId: row.seriesId, targets: eventTargets }) : null
      const isInAudience = inAudience(memberships, { startsAt: row.startsAt, targets: eventTargets }, now)
      const item: UpcomingEvent = {
        id: row.id,
        title: row.title,
        type: row.type,
        rehearsalKind: kind,
        rehearsalChoir:
          kind === "ChoirRehearsal" || kind === "ExtraRehearsal" ? (eventTargets[0]?.group?.name ?? null) : null,
        inAudience: isInAudience,
        status: row.status as UpcomingEvent["status"],
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        allDay: row.allDay,
        location: row.locationText ?? row.locationName,
        response:
          row.endsAt > now && row.status === "Published" && collectsResponses(row.participationMode) && isInAudience
            ? { answer: row.answer, respondBy: row.respondBy }
            : null
      }
      const pending =
        row.participationMode === "ResponseRequiredStrict" &&
        row.attendanceId === null &&
        evaluatePermission(
          { userId, isAdmin },
          {
            action: "attendance.reportOwn",
            context: { event: row, targets: eventTargets, memberships, ownRecord: null, now }
          }
        )
      return [{ item, pending, cursor: { startsAt: row.cursorDate, title: row.title, id: row.id } }]
    })
    return { rows, visible }
  }

  const period = when === "recent" ? lte(event.endsAt, now) : gt(event.endsAt, now)
  // Scan bounded candidate batches, but only visible events count toward a page.
  const page: Awaited<ReturnType<typeof readCandidates>>["visible"] = []
  let cursor = after
  const batchSize = limit === undefined ? undefined : Math.max(limit + 1, 50)
  while (true) {
    const { rows, visible } = await readCandidates(period, cursor, batchSize)
    page.push(...visible)
    if (batchSize === undefined || rows.length < batchSize || (limit !== undefined && page.length > limit)) break
    const last = rows.at(-1)
    if (!last) break
    cursor = { startsAt: last.cursorDate, title: last.title, id: last.id }
  }
  const items = limit === undefined ? page : page.slice(0, limit)
  const last = items.at(-1)
  const nextCursor = limit !== undefined && page.length > limit && last ? encodeCalendarCursor(last.cursor) : null

  // Pending attendance is limited by the self-report window, not by the calendar page size.
  const pendingAttendance =
    when === "upcoming" && !after && scope !== "all"
      ? (
          await readCandidates(
            and(
              lte(event.endsAt, now),
              gt(event.endsAt, new Date(now.getTime() - SELF_REPORT_DAYS * 24 * 60 * 60 * 1000)),
              eq(event.status, "Published"),
              eq(event.participationMode, "ResponseRequiredStrict"),
              isNull(eventAttendance.id)
            ),
            null
          )
        ).visible
          .filter(({ pending }) => pending)
          .map(({ item }) => item)
      : []
  return { events: items.map(({ item }) => item), pendingAttendance, nextCursor }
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
  const canManage = evaluatePermission(viewer, { action: "event.manage", context })
  const own = hasAttendance(row, now) ? await ownAttendance(database, row.id, viewer.userId) : null
  const canSelfReport = evaluatePermission(viewer, {
    action: "attendance.reportOwn",
    context: { event: row, targets, memberships, ownRecord: own, now }
  })
  const canManageAttendance =
    hasAttendance(row, now) &&
    (canManage || (await attendanceRoster(database, { ...row, targets }, viewer, facts, now)) !== null)

  const details = await database
    .select({ label: eventDetail.label, value: eventDetail.value })
    .from(eventDetail)
    .where(eq(eventDetail.eventId, row.id))
    .orderBy(asc(eventDetail.sortOrder), asc(eventDetail.id))

  return {
    canManage,
    attendance:
      own || canSelfReport || canManageAttendance
        ? {
            own: own ? { status: own.status, selfReported: own.recordedBy === viewer.userId } : null,
            canSelfReport,
            canManage: canManageAttendance
          }
        : null,
    canViewResponses:
      canManage &&
      (collectsResponses(row.participationMode) ||
        (
          await database
            .select({ id: eventResponse.id })
            .from(eventResponse)
            .where(eq(eventResponse.eventId, row.id))
            .limit(1)
        ).length > 0),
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
          choirId:
            row.type === "Rehearsal" &&
            targets.length === 1 &&
            targets[0]?.groupType === "choir" &&
            targets[0].voiceFamily === null
              ? targets[0].groupId
              : null,
          now
        })
      : null
  }
}

/**
 * Never carries others' comments or reasons; only attending names and, for a whole-choir rehearsal, voices.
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
  viewer: { inAudience: boolean; choirId: string | null; now: Date }
) {
  const { now } = viewer
  const responses = await listResponses(database, row.id)
  const own = responses.find(({ userId }) => userId === viewerId) ?? null
  // Use the voice in the targeted choir on the event date, not today's membership or another choir.
  const voices = new Map<string, Voice>()
  if (viewer.choirId) {
    const memberships = await listMembershipsOnDate(database, {
      date: stockholmDate(row.startsAt),
      groupIds: [viewer.choirId]
    })
    for (const { userId, groupType, choirId, voice } of memberships) {
      if (groupType === "section" && choirId === viewer.choirId && voice) voices.set(userId, voice)
    }
  }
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
    summary: {
      groupByVoice: viewer.choirId !== null,
      attending: responses.flatMap(({ answer, name, userId }) =>
        answer === "Yes" && name ? [{ name, voice: userId ? (voices.get(userId) ?? null) : null }] : []
      )
    }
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
export async function listCurrentUpcomingEvents(
  { database, authorize }: EventsAccess,
  now: Date,
  when: CalendarPeriod = "upcoming",
  options: CalendarOptions = {}
) {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    if (options.scope === "all") access.requirePermission({ action: "admin.access" })
    await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds: [] })
    return listUpcomingEventsForUser(tx, actor.userId, now, options.scope === "all" && actor.isAdmin, when, options)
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
