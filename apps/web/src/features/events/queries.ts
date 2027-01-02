import {
  getEventAttendance,
  getEventEditor,
  getEventFormOptions,
  getEventPage,
  getEventRegistrations,
  getEventResponses,
  getRehearsalSchedule,
  listAbsenceReasons,
  listLocations,
  listManagedEvents,
  listUpcomingEvents
} from "@csk-hub/api-client"
import type { EventFormValues } from "@csk-hub/shared/features/events/form-values"
import {
  EVENT_STATUSES,
  EVENT_TYPES,
  type EventStatus,
  type EventType,
  type OfficialEventType
} from "@csk-hub/shared/features/events/model"
import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import { type InfiniteData, infiniteQueryOptions, type QueryClient, queryOptions } from "@tanstack/react-query"
import { z } from "zod"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { type QueryData, read } from "@/core/api-client/result"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { prefetchDocumentReferences } from "@/features/references/queries"
import { firstSearchParam, searchParam } from "@/core/navigation/search"

type Dated<T> = Omit<T, "startsAt" | "endsAt"> & { startsAt: Date; endsAt: Date }

function dated<T extends { startsAt: string; endsAt: string }>(item: T): Dated<T> {
  return { ...item, startsAt: new Date(item.startsAt), endsAt: new Date(item.endsAt) }
}

function dateOrNull(value: string | null) {
  return value ? new Date(value) : null
}

/** Every Events read, so an Events change refreshes them together. */
export const eventsQueryKey = ["events"] as const
const calendarQueryKey = [...eventsQueryKey, "calendar"] as const

/** The chosen organising context survives a reload of the new Event form. */
export const newEventSearch = z.object({ organiser: searchParam(z.union([z.uuid(), z.literal("personal")])) })

/** The Events page's address: `?type=` shows only Events of that type. */
export const upcomingEventsSearch = z.object({
  type: firstSearchParam(z.enum(EVENT_TYPES)),
  when: firstSearchParam(z.enum(["upcoming", "recent"]))
})

type CalendarPeriod = "upcoming" | "recent"

async function readCalendar(query: {
  when: CalendarPeriod
  type?: EventType
  limit?: number
  cursor?: string
  scope?: "personal" | "all"
}) {
  const data = await read(listUpcomingEvents({ query }))
  const parse = (item: (typeof data.items)[number]) => ({
    ...dated(item),
    response: item.response && { answer: item.response.answer, respondBy: dateOrNull(item.response.respondBy) }
  })
  return {
    events: data.items.map(parse),
    pendingAttendance: (data.pendingAttendance ?? []).map(parse),
    permissions: data.permissions,
    nextCursor: data.nextCursor
  }
}

type CalendarPage = Awaited<ReturnType<typeof readCalendar>>

export const memberEventsQuery = (when: CalendarPeriod, type?: EventType, scope: "personal" | "all" = "personal") =>
  infiniteQueryOptions({
    queryKey: [...calendarQueryKey, scope, when, type],
    staleTime: BRIEFLY_FRESH,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => readCalendar({ when, type, limit: 20, cursor: pageParam, scope }),
    getNextPageParam: (page) => page.nextCursor ?? undefined
  })

// Home's next personal event may be beyond the first page of an administrator's overall calendar.
export const upcomingEventsQuery = queryOptions({
  queryKey: [...eventsQueryKey, "upcoming"],
  staleTime: BRIEFLY_FRESH,
  queryFn: () => readCalendar({ when: "upcoming" })
})

export type UpcomingEvent = QueryData<typeof upcomingEventsQuery>["events"][number]

/** An Event as Home or the calendar already loaded it: its title, status, time and place. */
export function eventFromCalendar(queryClient: QueryClient, eventId: string) {
  const home = queryClient.getQueryData(upcomingEventsQuery.queryKey)
  const calendars = queryClient.getQueriesData<InfiniteData<CalendarPage>>({ queryKey: calendarQueryKey })
  const pages = [...(home ? [home] : []), ...calendars.flatMap(([, calendar]) => calendar?.pages ?? [])]
  return pages
    .flatMap(({ events, pendingAttendance }) => [...events, ...pendingAttendance])
    .find((event) => event.id === eventId)
}

export function eventPageQuery(eventId: string) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "page", eventId],
    queryFn: async ({ client, signal }) => {
      const account = sessionScope(client.getQueryData(sessionQuery.queryKey))
      const page = await read(getEventPage({ path: { eventId }, signal }))
      if (account && !signal.aborted && sessionScope(client.getQueryData(sessionQuery.queryKey)) === account)
        prefetchDocumentReferences(client, account, [page.description as RichTextDocument | null], true)
      const { responses, registration } = page
      return {
        ...dated(page),
        description: page.description as RichTextDocument | null,
        callTime: dateOrNull(page.callTime),
        responses: responses && {
          ...responses,
          respondBy: dateOrNull(responses.respondBy),
          own: responses.own && { ...responses.own, respondedAt: new Date(responses.own.respondedAt) }
        },
        registration: registration && {
          ...registration,
          respondBy: dateOrNull(registration.respondBy),
          own: registration.own && {
            ...registration.own,
            registeredAt: new Date(registration.own.registeredAt),
            withdrawnAt: dateOrNull(registration.own.withdrawnAt)
          }
        }
      }
    }
  })
}

export type EventPage = QueryData<ReturnType<typeof eventPageQuery>>

/** The management list's filters, as its address carries them. */
export type EventListFilters = {
  /** Upcoming Events have not ended yet; past ones have. */
  when: "upcoming" | "past"
  status?: EventStatus
  type?: EventType
  /** Mine by default; an official type's Admin page lists all that the caller is responsible for. */
  scope?: "mine" | "responsible"
}

const when = searchParam(z.enum(["upcoming", "past"]))

/** The management list's address: `?when=past`, `?status=` and `?type=` filter it. */
export const eventListSearch = z.object({
  when,
  status: searchParam(z.enum(EVENT_STATUSES)),
  type: searchParam(z.enum(EVENT_TYPES))
})

/** The filters an address asks for; the list shows upcoming Events unless it asks for past ones. */
export function eventListFilters({ when, status, type }: z.output<typeof eventListSearch>): EventListFilters {
  return { when: when ?? "upcoming", status, type }
}

/** An official type's Admin page: `?when=past` and `?status=` filter it. */
export const officialEventSearch = eventListSearch.omit({ type: true })

export function officialEventFilters(
  type: OfficialEventType,
  search: Partial<z.output<typeof officialEventSearch>>
): EventListFilters {
  return { when: search.when ?? "upcoming", status: search.status, type, scope: "responsible" }
}

/** The Events the caller may manage, and their Events capabilities. */
export function managedEventsQuery({ when, status, type, scope = "mine" }: EventListFilters) {
  return infiniteQueryOptions({
    queryKey: [...eventsQueryKey, "managed", { when, status, type, scope }],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const managed = await read(listManagedEvents({ query: { when, status, type, scope, cursor: pageParam } }))
      return { ...managed, items: managed.items.map(dated) }
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined
  })
}

export type ManagedEvent = QueryData<ReturnType<typeof managedEventsQuery>>["items"][number]

export const eventFormOptionsQuery = queryOptions({
  queryKey: [...eventsQueryKey, "form-options"],
  queryFn: () => read(getEventFormOptions())
})

export type EventFormOptions = QueryData<typeof eventFormOptionsQuery>

export function eventEditorQuery(eventId: string) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "editor", eventId],
    queryFn: async () => {
      const editor = await read(getEventEditor({ path: { eventId } }))
      return {
        ...editor,
        values: {
          ...editor.values,
          description: editor.values.description as RichTextDocument | null
        } satisfies EventFormValues
      }
    }
  })
}

export type EventEditor = QueryData<ReturnType<typeof eventEditorQuery>>

export function eventResponsesQuery(eventId: string) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "responses", eventId],
    queryFn: async () => {
      const view = await read(getEventResponses({ path: { eventId } }))
      return {
        ...view,
        responses: view.responses.map((response) => ({ ...response, respondedAt: new Date(response.respondedAt) }))
      }
    }
  })
}

export function eventAttendanceQuery(eventId: string) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "attendance", eventId],
    queryFn: () => read(getEventAttendance({ path: { eventId } }))
  })
}

export type EventAttendanceRoster = QueryData<ReturnType<typeof eventAttendanceQuery>>

export type EventResponsesView = QueryData<ReturnType<typeof eventResponsesQuery>>

/** The roster an Event's managers review: confirmed, waitlisted and withdrawn, with every answer. */
export function eventRegistrationsQuery(eventId: string) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "registrations", eventId],
    queryFn: async () => {
      const roster = await read(getEventRegistrations({ path: { eventId } }))
      const entry = (row: (typeof roster.confirmed)[number]) => ({
        ...row,
        registeredAt: new Date(row.registeredAt),
        withdrawnAt: dateOrNull(row.withdrawnAt)
      })
      return {
        ...roster,
        respondBy: dateOrNull(roster.respondBy),
        confirmed: roster.confirmed.map(entry),
        waitlisted: roster.waitlisted.map(entry),
        withdrawn: roster.withdrawn.map(entry)
      }
    }
  })
}

export type EventRegistrations = QueryData<ReturnType<typeof eventRegistrationsQuery>>

/** Every read that lists Events. */
export const eventListReads = [
  calendarQueryKey,
  upcomingEventsQuery.queryKey,
  [...eventsQueryKey, "managed"],
  [...eventsQueryKey, "rehearsal-schedule"]
]

/** Every read about one Event. */
export const singleEventReads = (eventId: string) =>
  [eventPageQuery, eventEditorQuery, eventResponsesQuery, eventAttendanceQuery, eventRegistrationsQuery].map(
    (query) => query(eventId).queryKey
  )

export const locationsQuery = queryOptions({
  queryKey: [...eventsQueryKey, "locations"],
  queryFn: async () => (await read(listLocations())).items
})

export type LocationRow = QueryData<typeof locationsQuery>[number]

export const absenceReasonsQuery = queryOptions({
  queryKey: [...eventsQueryKey, "absence-reasons"],
  queryFn: async () => (await read(listAbsenceReasons())).items
})

export type AbsenceReasonRow = QueryData<typeof absenceReasonsQuery>[number]

export type ScheduleFilters = { when: "upcoming" | "past"; choirGroupId?: string }

/** The rehearsal schedule's address: `?when=past` and `?choir=<choir group ID>` filter it. */
export const scheduleSearch = z.object({ when, choir: searchParam(z.uuid()) })

/** The schedule's filters an address asks for; upcoming rehearsals unless it asks for past ones. */
export function scheduleFilters({ when, choir }: z.output<typeof scheduleSearch>): ScheduleFilters {
  return { when: when ?? "upcoming", choirGroupId: choir }
}

export function rehearsalScheduleQuery({ when, choirGroupId }: ScheduleFilters) {
  return queryOptions({
    queryKey: [...eventsQueryKey, "rehearsal-schedule", { when, choirGroupId }],
    queryFn: async () => {
      const schedule = await read(getRehearsalSchedule({ query: { when, choir: choirGroupId } }))
      return { ...schedule, rehearsals: schedule.rehearsals.map(dated) }
    }
  })
}

export type RehearsalSchedule = QueryData<ReturnType<typeof rehearsalScheduleQuery>>
