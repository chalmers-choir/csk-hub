import { REHEARSAL_KINDS } from "@csk-hub/shared/features/events/model"
import { VOICES } from "@csk-hub/shared/shared/enum-values"
import { $, createRoute, type RouteHandler, z } from "@hono/zod-openapi"
import {
  createRouter,
  CursorQuerySchema,
  errorResponses,
  instant,
  jsonResponse,
  type MemberEnv,
  notFound,
  requireMember,
  validationFailure
} from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { getEventManagementCapabilities } from "../access"
import { decodeCalendarCursor } from "../calendar/cursor"
import { getCurrentEventPage } from "../calendar/event-page"
import { CALENDAR_PAGE_SIZE, listCurrentUpcomingEvents } from "../calendar/upcoming"
import { eventsAccess, iso, permissionsOf } from "./context"
import { AttendanceStatusSchema } from "./attendance"
import { AnswerSchema, OwnResponseSchema } from "./responses"
import {
  EventTypeSchema,
  eventIdParams,
  ManagementCapabilitiesSchema,
  NullableEventDocumentSchema,
  ParticipationModeSchema,
  TargetSchema
} from "./schemas"

const RehearsalKindSchema = z.enum(REHEARSAL_KINDS)

const UpcomingEventSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    type: EventTypeSchema,
    rehearsalKind: RehearsalKindSchema.nullable().openapi({ description: "Set exactly on a Rehearsal." }),
    rehearsalChoir: z
      .string()
      .nullable()
      .openapi({ description: "Name of the single whole choir targeted by a Rehearsal, otherwise null." }),
    inAudience: z
      .boolean()
      .openapi({ description: "Whether the Event actually targets the caller, independent of management visibility." }),
    status: z.enum(["Published", "Cancelled"]),
    startsAt: instant(),
    endsAt: instant(),
    allDay: z.boolean(),
    location: z
      .string()
      .nullable()
      .openapi({ description: "The Event's own location text when set, otherwise its Location's name." }),
    response: z.object({ answer: AnswerSchema.nullable(), respondBy: instant().nullable() }).nullable().openapi({
      description:
        "Set on a Published Event taking Responses when the caller is in its Audience; `answer` is the caller's."
    })
  })
  .openapi("UpcomingEvent")

const UpcomingEventsSchema = z
  .object({
    items: z.array(UpcomingEventSchema),
    nextCursor: z.string().nullable(),
    pendingAttendance: z
      .array(UpcomingEventSchema)
      .openapi({ description: "Recently ended Events with required attendance not yet recorded for the caller." }),
    permissions: ManagementCapabilitiesSchema
  })
  .openapi("UpcomingEvents", { description: "Soonest first; an Event stays upcoming until it has ended." })

const EventPageSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    type: EventTypeSchema,
    rehearsalKind: RehearsalKindSchema.nullable(),
    status: z.enum(["Published", "Cancelled"]),
    description: NullableEventDocumentSchema,
    startsAt: instant(),
    endsAt: instant(),
    allDay: z.boolean(),
    callTime: instant().nullable(),
    locationText: z.string().nullable(),
    location: z.object({ name: z.string(), address: z.string().nullable(), mapUrl: z.string().nullable() }).nullable(),
    organiserGroup: NullableGroupLabelSchema,
    details: z.array(z.object({ label: z.string(), value: z.string() })),
    leaderName: z.string().nullable(),
    responsibleName: z.string().nullable(),
    costInfo: z.string().nullable(),
    targets: z.array(TargetSchema).openapi({ description: "Unsorted; empty means everyone in CSK." }),
    permissions: z
      .object({
        manage: z.boolean().openapi({ description: "May open the Event's management page." }),
        viewResponses: z.boolean().openapi({ description: "May open the managing Event responses view." }),
        respond: z.boolean().openapi({ description: "In the Audience of a Published Event that has not started." })
      })
      .openapi({ description: "UI hints; every operation checks again." }),
    attendance: z
      .object({
        own: z.object({ status: AttendanceStatusSchema, selfReported: z.boolean() }).nullable(),
        canSelfReport: z.boolean(),
        canManage: z.boolean()
      })
      .nullable()
      .openapi({
        description: "Only the caller’s own actual attendance and their independently enforced permissions."
      }),
    responses: z
      .object({
        mode: ParticipationModeSchema,
        respondBy: instant().nullable(),
        own: OwnResponseSchema.nullable(),
        reasons: z.array(z.object({ id: z.string(), label: z.string() })).openapi({
          description: "The Absence reasons the caller may pick: the active ones and the one they already gave."
        }),
        summary: z
          .object({
            groupByVoice: z.boolean(),
            attending: z.array(z.object({ name: z.string(), voice: z.enum(VOICES).nullable() }))
          })
          .openapi({ description: "Attending names and, for a whole-choir rehearsal, their voice on the event date." })
      })
      .nullable()
      .openapi({ description: "Null when the Event collects no Responses. Never carries others' comments or reasons." })
  })
  .openapi("EventPage", {
    description: "An Event as its Audience reads it. A Gig's external contact is never part of it."
  })

function isoOrNull(date: Date | null) {
  return date ? date.toISOString() : null
}

const listUpcomingEventsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events",
  operationId: "listUpcomingEvents",
  summary: "The caller's upcoming or ended Events, never a Draft.",
  request: {
    query: CursorQuerySchema.extend({
      when: z.enum(["upcoming", "recent"]).default("upcoming"),
      type: EventTypeSchema.optional(),
      scope: z.enum(["personal", "all"]).default("personal"),
      limit: z.coerce.number().int().min(1).max(100).optional()
    })
  },
  tags: ["events"],
  responses: {
    200: jsonResponse("The caller's calendar.", UpcomingEventsSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const getEventPageRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/{eventId}",
  operationId: "getEventPage",
  summary: "An Event as its Audience reads it, with the caller's own Response.",
  description:
    "A Draft, and any Event outside the caller's Audience unless they are an Admin or manage it, is 404 like a missing one.",
  tags: ["events"],
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse("The Event.", EventPageSchema),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const getEventPage: RouteHandler<typeof getEventPageRoute, MemberEnv> = async (c) => {
  const access = eventsAccess(c.var.services.database, c.var.actor)
  const page = await getCurrentEventPage(access, { eventId: c.req.valid("param").eventId, now: new Date() })
  if (!page) return notFound(c)
  const { canManage, canViewResponses, responses, ...rest } = page
  return c.json(
    {
      ...rest,
      startsAt: iso(page.startsAt),
      endsAt: iso(page.endsAt),
      callTime: isoOrNull(page.callTime),
      permissions: { manage: canManage, viewResponses: canViewResponses, respond: responses?.canRespond ?? false },
      responses: responses && {
        mode: responses.mode,
        respondBy: isoOrNull(responses.respondBy),
        own: responses.own && { ...responses.own, respondedAt: iso(responses.own.respondedAt) },
        reasons: responses.reasons,
        summary: responses.summary
      }
    },
    200
  )
}

/**
 * The caller's calendar and an Event's page. A malformed Event id is 404 like a missing Event.
 * `/events/{eventId}` would also match `/events/managed` and the other fixed paths, so the
 * feature mounts this router after theirs.
 */
export const calendarRouter = $(
  createRouter({ invalidParams: notFound })
    .openapi(listUpcomingEventsRoute, async (c) => {
      const access = eventsAccess(c.var.services.database, c.var.actor)
      const { when, cursor, limit, type, scope } = c.req.valid("query")
      const after = cursor ? decodeCalendarCursor(cursor) : null
      if (cursor && !after) return validationFailure(c, [{ path: ["cursor"], code: "invalid_value" }])
      const [{ events, pendingAttendance, nextCursor }, capabilities] = await Promise.all([
        listCurrentUpcomingEvents(access, {
          now: new Date(),
          when,
          after,
          type,
          scope,
          limit: limit ?? (when === "recent" || cursor ? CALENDAR_PAGE_SIZE : undefined)
        }),
        getEventManagementCapabilities(access)
      ])
      const serialize = (item: (typeof events)[number]) => ({
        ...item,
        startsAt: iso(item.startsAt),
        endsAt: iso(item.endsAt),
        response: item.response && { answer: item.response.answer, respondBy: isoOrNull(item.response.respondBy) }
      })
      return c.json(
        {
          items: events.map(serialize),
          nextCursor,
          pendingAttendance: pendingAttendance.map(serialize),
          permissions: permissionsOf(capabilities)
        },
        200
      )
    })
    .openapi(getEventPageRoute, getEventPage)
)
