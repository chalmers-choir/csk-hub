import { createRoute, z } from "@hono/zod-openapi"
import {
  createRouter,
  CursorQuerySchema,
  errorResponses,
  instant,
  jsonResponse,
  requireMember,
  validationFailure
} from "@/core/http"
import { getEventManagementCapabilities, readEvents } from "../access"
import { decodeCalendarCursor } from "../calendar/cursor"
import { CALENDAR_PAGE_SIZE, listCurrentUpcomingEvents } from "../calendar/upcoming"
import { eventsAccess, iso, isoOrNull, permissionsOf } from "./context"
import { AnswerSchema } from "./responses"
import { EventTypeSchema, ManagementCapabilitiesSchema, RehearsalKindSchema } from "./schemas"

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
    inAudience: z.boolean().openapi({
      description: "Whether the Event is for the caller, and not just one they manage or that everyone may see."
    }),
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
        "Set on a Published Event taking Responses when it is for the caller or they have answered; `answer` is the caller's."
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

/** The caller's calendar. */
export const calendarRouter = createRouter().openapi(listUpcomingEventsRoute, async (c) => {
  const access = eventsAccess(c.var.services.database, c.var.actor)
  const { when, cursor, limit, type, scope } = c.req.valid("query")
  const after = cursor ? decodeCalendarCursor(cursor) : null
  if (cursor && !after) return validationFailure(c, [{ path: ["cursor"], code: "invalid_value" }])
  const { calendar, capabilities } = await readEvents(access, async (tx, reader) => ({
    calendar: await listCurrentUpcomingEvents(tx, reader, {
      now: new Date(),
      when,
      after,
      type,
      scope,
      limit: limit ?? (when === "recent" || cursor ? CALENDAR_PAGE_SIZE : undefined)
    }),
    capabilities: await getEventManagementCapabilities(tx, reader)
  }))
  const { events, pendingAttendance, nextCursor } = calendar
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
