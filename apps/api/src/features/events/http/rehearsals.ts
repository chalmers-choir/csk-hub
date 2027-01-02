import { SHORT_TEXT_MAX_LENGTH, TITLE_MAX_LENGTH } from "@csk-hub/shared/features/events/limits"
import { MAX_SERIES_DATES, type Weekday } from "@csk-hub/shared/features/events/model"
import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, domainError, errorResponses, instant, jsonBody, jsonResponse, requireMember } from "@/core/http"
import { GroupLabelSchema, NullableGroupLabelSchema } from "@/features/org-structure"
import { getRehearsalSchedule } from "../read-models/schedule/query"
import { createScheduledSeries, previewRehearsalSeries, publishRehearsalDrafts } from "../rehearsal-schedule"
import { eventsAccess, iso } from "./context"
import { commandFailures, EventStatusSchema, whenQuery } from "./schemas"

const RehearsalScheduleSchema = z
  .object({
    choirs: z
      .array(z.object({ id: z.string(), label: GroupLabelSchema }))
      .openapi({ description: "The active Choirs the caller may schedule, unsorted." }),
    locations: z.array(z.object({ id: z.string(), name: z.string(), active: z.boolean() })),
    rehearsals: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        status: EventStatusSchema,
        startsAt: instant(),
        endsAt: instant(),
        locationId: z.string().nullable(),
        locationText: z.string().nullable(),
        seriesName: z.string().nullable().openapi({ description: "Null for a single Rehearsal outside any Series." }),
        choirGroupId: z.string().nullable(),
        choir: NullableGroupLabelSchema.openapi({ description: "Null for several Choirs, or everyone in CSK." })
      })
    ),
    today: z.string().openapi({ description: "Today in Europe/Stockholm, the earliest day a Series may start." }),
    canManageSeries: z.boolean().openapi({ description: "May generate a Series and publish Drafts in bulk." })
  })
  .openapi("RehearsalSchedule")

const getRehearsalScheduleRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/rehearsal-schedule",
  operationId: "getRehearsalSchedule",
  summary: "The whole-Choir Rehearsals the caller may manage, with the Choirs and Locations to choose from.",
  description:
    "Admins and current Board Position holders can generate Series and publish Drafts in bulk. Current Conductors can manage individual Rehearsals of their own active Choir.",
  tags: ["events"],
  request: { query: z.object({ when: whenQuery, choir: z.uuid().optional() }) },
  responses: {
    200: jsonResponse("The schedule.", RehearsalScheduleSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

const previewRehearsalSeriesRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/rehearsal-schedule/preview",
  operationId: "previewRehearsalSeries",
  summary: "The dates a weekly Series would get, each flagged when the Choir already rehearses that day.",
  tags: ["events"],
  request: jsonBody(
    z
      .object({
        choirGroupId: z.uuid(),
        weekday: z.int().min(1).max(7).openapi({ description: "ISO weekday: 1 is Monday." }),
        firstDay: z.string(),
        lastDay: z.string()
      })
      .openapi("RehearsalSeriesPreviewInput")
  ),
  responses: {
    200: jsonResponse(
      "The dates, in order.",
      z.object({ dates: z.array(z.object({ date: z.string(), taken: z.boolean() })) }).openapi("RehearsalSeriesPreview")
    ),
    ...commandFailures
  }
})

const createRehearsalSeriesRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/rehearsal-series",
  operationId: "createRehearsalSeries",
  summary: "Creates a Series of Draft Rehearsals for a whole Choir on the given dates, all or nothing.",
  tags: ["events"],
  request: jsonBody(
    z
      .object({
        name: z.string().max(SHORT_TEXT_MAX_LENGTH),
        choirGroupId: z.uuid(),
        title: z.string().max(TITLE_MAX_LENGTH),
        dates: z.array(z.string()).max(MAX_SERIES_DATES),
        startTime: z.string().openapi({ description: "Stockholm wall-clock `HH:mm`, the same on every date." }),
        endTime: z.string(),
        locationId: z.uuid().nullable()
      })
      .openapi("RehearsalSeriesInput")
  ),
  responses: {
    201: jsonResponse(
      "The new Series.",
      z.object({ seriesId: z.string(), count: z.int() }).openapi("CreatedRehearsalSeries")
    ),
    ...commandFailures
  }
})

const publishRehearsalDraftsRoute = createRoute({
  method: "post",
  middleware: requireMember,
  path: "/events/rehearsal-schedule/publish",
  operationId: "publishRehearsalDrafts",
  summary: "Publishes the listed Draft Rehearsals, all or nothing; any no longer a Draft is left as it is.",
  tags: ["events"],
  request: jsonBody(z.object({ eventIds: z.array(z.uuid()).min(1).max(200) }).openapi("PublishRehearsalDraftsInput")),
  responses: {
    200: jsonResponse("How many were published.", z.object({ published: z.int() }).openapi("PublishedRehearsals")),
    ...commandFailures
  }
})

/** The rehearsal schedule: previewing, creating and publishing a Choir's Series Rehearsals. */
export const rehearsalsRouter = createRouter()
  .openapi(getRehearsalScheduleRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const { when, choir } = c.req.valid("query")
    const schedule = await getRehearsalSchedule(access, { when, choirGroupId: choir, now: new Date() })
    return c.json(
      {
        ...schedule,
        rehearsals: schedule.rehearsals.map((row) => ({
          ...row,
          startsAt: iso(row.startsAt),
          endsAt: iso(row.endsAt)
        }))
      },
      200
    )
  })
  .openapi(previewRehearsalSeriesRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const input = c.req.valid("json")
    const result = await previewRehearsalSeries(access, { ...input, weekday: input.weekday as Weekday })
    if (!result.success) return domainError(c, result.error)
    return c.json({ dates: result.data }, 200)
  })
  .openapi(createRehearsalSeriesRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const result = await createScheduledSeries(access, c.req.valid("json"))
    if (!result.success) return domainError(c, result.error)
    return c.json(result.data, 201)
  })
  .openapi(publishRehearsalDraftsRoute, async (c) => {
    const access = eventsAccess(c.var.services.database, c.var.actor)
    const result = await publishRehearsalDrafts(access, c.req.valid("json").eventIds)
    if (!result.success) return domainError(c, result.error)
    if (result.data > 0) c.var.services.scheduleDelivery()
    return c.json({ published: result.data }, 200)
  })
