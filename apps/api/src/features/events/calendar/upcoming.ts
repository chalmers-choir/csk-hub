import { stockholmDate } from "@csk-hub/shared/core/dates"
import {
  collectsResponses,
  type EventStatus,
  type EventType,
  type RehearsalKind,
  type RsvpAnswer
} from "@csk-hub/shared/features/events/model"
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, type SQL } from "drizzle-orm"
import { SELF_REPORT_DAYS } from "@/core/authz/attendance-policies"
import { inAudience, isOpenTo } from "@/core/authz/event-audience"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { event, eventAttendance, eventRegistration, eventResponse, location } from "@/core/db/schema/events"
import { getAudienceMember, getGroupAuthorizationFacts, lockGroupAuthorizationFacts } from "@/features/org-structure"
import { type EventsAccess, eventGroupContext, type GroupFacts } from "../access"
import {
  afterCalendarCursor,
  type CalendarCursor,
  type CalendarPeriod,
  cursorDate,
  encodeCalendarCursor
} from "./cursor"
import { type CalendarTarget, rehearsalKindOf, rehearsedChoir, targetsOf } from "./targets"

export type UpcomingEvent = {
  id: string
  title: string
  type: EventType
  /** Set exactly on a Rehearsal: how it is labelled instead of its type. */
  rehearsalKind: RehearsalKind | null
  /** The choir name only when a rehearsal targets exactly one whole choir. */
  rehearsalChoir: string | null
  /** True when the Event is for this User, and not just one they manage or that everyone may see. */
  inAudience: boolean
  status: Extract<EventStatus, "Published" | "Cancelled">
  startsAt: Date
  endsAt: Date
  allDay: boolean
  /** The Event's own location text when set, otherwise its Location's name. */
  location: string | null
  /**
   * Set on Published Events taking Responses for their Audience: the User's answer, null before one. Someone it isn't
   * for is never asked, so for them it is set only once they have answered.
   */
  response: { answer: RsvpAnswer | null; respondBy: Date | null } | null
}

export type UpcomingEvents = { events: UpcomingEvent[]; pendingAttendance: UpcomingEvent[]; nextCursor: string | null }

type CalendarOptions = {
  now: Date
  when?: CalendarPeriod
  /** Without a limit, the whole period. */
  limit?: number
  after?: CalendarCursor | null
  type?: EventType
  scope?: "personal" | "all"
}

export const CALENDAR_PAGE_SIZE = 20
const SMALLEST_BATCH = 50
const DAY_IN_MS = 24 * 60 * 60 * 1000

/** The caller's calendar, or every published Event for an Admin who asks for all of them. */
export async function listCurrentUpcomingEvents({ database, authorize }: EventsAccess, options: CalendarOptions) {
  return database.transaction(async (tx) => {
    const access = await authorize(tx)
    const { userId, isAdmin } = access.requirePermission({ action: "app.access" })
    if (options.scope === "all") access.requirePermission({ action: "admin.access" })
    await lockGroupAuthorizationFacts(tx, { userId, groupIds: [] })

    // An Admin's own calendar shows what they would see without the role.
    return listUpcomingEvents(tx, { userId, isAdmin: options.scope === "all" && isAdmin }, options)
  })
}

/** Published and cancelled Events the viewer may see, with their Memberships and status read at each Event's start. */
export async function listUpcomingEvents(
  database: Database,
  viewer: { userId: string; isAdmin: boolean },
  { now, when = "upcoming", limit, after, type, scope }: CalendarOptions
): Promise<UpcomingEvents> {
  const facts = await getGroupAuthorizationFacts(database, viewer.userId)
  const calendar = { viewer, facts, now, when, type }

  const visible = await readPage(database, calendar, { after, limit })
  const page = limit === undefined ? visible : visible.slice(0, limit)
  const last = page.at(-1)
  const hasMore = visible.length > page.length

  const firstPageOfOwnCalendar = when === "upcoming" && !after && scope !== "all"
  return {
    events: page.map(({ item }) => item),
    pendingAttendance: firstPageOfOwnCalendar ? await listPendingAttendance(database, calendar) : [],
    nextCursor: hasMore && last ? encodeCalendarCursor(last.cursor) : null
  }
}

type Calendar = {
  viewer: { userId: string; isAdmin: boolean }
  facts: GroupFacts
  now: Date
  when: CalendarPeriod
  type: EventType | undefined
}

/** Hidden Events take up no room on a page, so this reads on until the page is full or the Events run out. */
async function readPage(
  database: Database,
  calendar: Calendar,
  { after, limit }: Pick<CalendarOptions, "after" | "limit">
) {
  const { now, when } = calendar
  const period = when === "recent" ? lte(event.endsAt, now) : gt(event.endsAt, now)
  if (limit === undefined) return visibleTo(database, calendar, await readEvents(database, calendar, { period, after }))

  const batchSize = Math.max(limit + 1, SMALLEST_BATCH)
  const page: VisibleEvent[] = []
  let cursor = after
  while (true) {
    const rows = await readEvents(database, calendar, { period, after: cursor, limit: batchSize })
    page.push(...(await visibleTo(database, calendar, rows)))

    const last = rows.at(-1)
    if (!last || rows.length < batchSize || page.length > limit) return page
    cursor = cursorOf(last)
  }
}

/** Events the viewer attended or missed without saying so, for as long as they may still report it. */
async function listPendingAttendance(database: Database, calendar: Calendar) {
  const { now } = calendar
  const reportable = and(
    lte(event.endsAt, now),
    gt(event.endsAt, new Date(now.getTime() - SELF_REPORT_DAYS * DAY_IN_MS)),
    eq(event.status, "Published"),
    eq(event.participationMode, "ResponseRequiredStrict"),
    isNull(eventAttendance.id)
  )
  const rows = await readEvents(database, calendar, { period: reportable })
  const visible = await visibleTo(database, calendar, rows)
  return visible.filter(({ pending }) => pending).map(({ item }) => item)
}

type EventRow = Awaited<ReturnType<typeof readEvents>>[number]
type VisibleEvent = Awaited<ReturnType<typeof visibleTo>>[number]

async function readEvents(
  database: Database,
  { viewer: { userId }, when, type }: Calendar,
  {
    period,
    after,
    limit,
    snapshot
  }: { snapshot?: boolean; period: SQL | undefined; after?: CalendarCursor | null; limit?: number }
) {
  const rows = database
    .select({
      id: event.id,
      title: event.title,
      type: event.type,
      status: event.status,
      startsAt: event.startsAt,
      cursorDate,
      endsAt: event.endsAt,
      allDay: event.allDay,
      organiserGroupId: event.organiserGroupId,
      createdBy: event.createdBy,
      seriesId: event.seriesId,
      locationText: event.locationText,
      locationName: location.name,
      participationMode: event.participationMode,
      audienceMembership: event.audienceMembership,
      visibility: event.visibility,
      audienceAll: event.audienceAll,
      respondBy: event.respondBy,
      answer: eventResponse.answer,
      attendanceId: eventAttendance.id,
      registrationStatus: eventRegistration.status
    })
    .from(event)
    .leftJoin(location, eq(location.id, event.locationId))
    .leftJoin(eventResponse, and(eq(eventResponse.eventId, event.id), eq(eventResponse.userId, userId)))
    .leftJoin(eventRegistration, and(eq(eventRegistration.eventId, event.id), eq(eventRegistration.userId, userId)))
    .leftJoin(eventAttendance, and(eq(eventAttendance.eventId, event.id), eq(eventAttendance.userId, userId)))
    .where(
      and(
        ne(event.status, "Draft"),
        type ? eq(event.type, type) : undefined,
        period,
        after ? afterCalendarCursor(when, after) : undefined
      )
    )
    .orderBy(when === "recent" ? desc(event.startsAt) : asc(event.startsAt), asc(event.title), asc(event.id))
  if (!snapshot) rows.for("share", { of: event })

  return limit === undefined ? rows : rows.limit(limit)
}

async function visibleTo(database: Database, { viewer, facts, now }: Calendar, rows: EventRow[]) {
  if (rows.length === 0) return []

  const eventIds = rows.map(({ id }) => id)
  const targetsByEvent = await targetsOf(database, eventIds)
  const earliest = rows.map(({ startsAt }) => stockholmDate(startsAt)).reduce(earlier, stockholmDate(now))
  const member = await getAudienceMember(database, { userId: viewer.userId, from: earliest })

  return rows.flatMap((row) => {
    const targets = targetsByEvent.get(row.id) ?? []
    const holdsPlace = row.registrationStatus === "Registered"
    const mayView = evaluatePermission(viewer, {
      action: "event.view",
      context: {
        ...eventGroupContext(facts, row.organiserGroupId),
        event: row,
        targets,
        member,
        holdsPlace,
        now
      }
    })
    if (!mayView) return []

    const mayReportOwn = evaluatePermission(viewer, {
      action: "attendance.reportOwn",
      context: { event: row, targets, member, holdsPlace, ownRecord: null, now }
    })
    const isInAudience = inAudience(member, { ...row, targets }, now)
    const answeredAnyway = row.answer !== null && isOpenTo(member, { ...row, targets }, now)
    const pending =
      isInAudience && row.participationMode === "ResponseRequiredStrict" && row.attendanceId === null && mayReportOwn

    const item = toUpcomingEvent(row, targets, { isInAudience, showsAnswer: isInAudience || answeredAnyway, now })
    return [{ item, pending, cursor: cursorOf(row) }]
  })
}

function toUpcomingEvent(
  row: EventRow,
  targets: CalendarTarget[],
  { isInAudience, showsAnswer, now }: { isInAudience: boolean; showsAnswer: boolean; now: Date }
): UpcomingEvent {
  const takesResponse =
    showsAnswer && row.status === "Published" && row.endsAt > now && collectsResponses(row.participationMode)

  return {
    id: row.id,
    title: row.title,
    type: row.type,
    rehearsalKind: rehearsalKindOf(row, targets),
    rehearsalChoir: rehearsedChoir(row, targets)?.group?.name ?? null,
    inAudience: isInAudience,
    status: row.status as UpcomingEvent["status"],
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    allDay: row.allDay,
    location: row.locationText ?? row.locationName,
    response: takesResponse ? { answer: row.answer, respondBy: row.respondBy } : null
  }
}

function cursorOf(row: EventRow): CalendarCursor {
  return { startsAt: row.cursorDate, title: row.title, id: row.id }
}

function earlier(a: string, b: string) {
  return a < b ? a : b
}

/** In a read-only snapshot, apply the calendar's visibility to a fixed selection, past and future. */
export async function referencedEvents(database: Database, viewer: Calendar["viewer"], ids: string[]) {
  const facts = await getGroupAuthorizationFacts(database, viewer.userId)
  const calendar: Calendar = { viewer, facts, now: new Date(), when: "upcoming", type: undefined }
  const rows = await readEvents(database, calendar, { period: inArray(event.id, ids), snapshot: true })
  return (await visibleTo(database, calendar, rows)).map(({ item }) => ({
    id: item.id,
    title: item.title,
    type: item.type,
    status: item.status,
    startsAt: item.startsAt.toISOString(),
    allDay: item.allDay
  }))
}
