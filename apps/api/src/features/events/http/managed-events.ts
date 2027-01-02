import { createRoute, z } from "@hono/zod-openapi"
import { createRouter, errorResponses, instant, jsonResponse, requireMember, validationFailure } from "@/core/http"
import { NullableGroupLabelSchema } from "@/features/org-structure"
import { getEventManagementCapabilities, readEvents } from "../access"
import { decodeCalendarCursor } from "../calendar/cursor"
import { listManagedEvents } from "../read-models/list/query"
import { eventsAccess, iso, permissionsOf } from "./context"
import { EventStatusSchema, EventTypeSchema, ManagementCapabilitiesSchema, TargetSchema, whenQuery } from "./schemas"

const ManagedEventSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    type: EventTypeSchema,
    status: EventStatusSchema,
    startsAt: instant(),
    endsAt: instant(),
    allDay: z.boolean(),
    organiserGroup: NullableGroupLabelSchema,
    organiserName: z.string().nullable().openapi({ description: "The member who organises it, in place of a Group." }),
    audienceAll: z.boolean().openapi({ description: "For everyone in CSK, and so without targets." }),
    targets: z.array(TargetSchema)
  })
  .openapi("ManagedEvent")

const ManagedEventsSchema = z
  .object({
    items: z.array(ManagedEventSchema),
    nextCursor: z.string().nullable(),
    permissions: ManagementCapabilitiesSchema
  })
  .openapi("ManagedEvents")

const listManagedEventsRoute = createRoute({
  method: "get",
  middleware: requireMember,
  path: "/events/managed",
  operationId: "listManagedEvents",
  summary: "The caller’s own managed Events, or every Event for an Admin requesting all, in pages.",
  tags: ["events"],
  request: {
    query: z.object({
      when: whenQuery,
      status: EventStatusSchema.optional(),
      type: EventTypeSchema.optional(),
      cursor: z.string().optional(),
      scope: z.enum(["mine", "responsible", "all"]).optional().openapi({
        description:
          "Mine by default. Responsible adds the Choir rehearsals the caller schedules and, for an Admin, every Event but others' Drafts. All requires Admin."
      })
    })
  },
  responses: {
    200: jsonResponse("The manageable Events.", ManagedEventsSchema),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403]
  }
})

/** The Events the caller may manage. */
export const managedEventsRouter = createRouter().openapi(listManagedEventsRoute, async (c) => {
  const access = eventsAccess(c.var.services.database, c.var.actor)
  const { cursor, ...filters } = c.req.valid("query")
  const after = cursor ? decodeCalendarCursor(cursor) : null
  if (cursor && !after) return validationFailure(c, [{ path: ["cursor"], code: "invalid_value" }])
  const { page, capabilities } = await readEvents(access, async (tx, scope) => ({
    page: await listManagedEvents(tx, scope, { ...filters, after, now: new Date() }),
    capabilities: await getEventManagementCapabilities(tx, scope)
  }))
  return c.json(
    {
      items: page.items.map((row) => ({ ...row, startsAt: iso(row.startsAt), endsAt: iso(row.endsAt) })),
      nextCursor: page.nextCursor,
      permissions: permissionsOf(capabilities)
    },
    200
  )
})
