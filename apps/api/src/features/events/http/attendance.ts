import { createRoute, z } from "@hono/zod-openapi"
import { VOICES } from "@csk-hub/shared/shared/enum-values"
import {
  createRouter,
  domainError,
  errorResponses,
  instant,
  jsonBody,
  jsonResponse,
  notFound,
  requireMember,
  validationHook
} from "@/core/http"
import { getAttendanceRoster, recordAttendance } from "../attendance"
import { eventsAccess, iso } from "./context"
import { commandFailures, eventIdParams } from "./schemas"

export const AttendanceStatusSchema = z.enum(["Present", "Absent", "Excused"])

const rosterRoute = createRoute({
  method: "get",
  path: "/events/{eventId}/attendance",
  operationId: "getEventAttendance",
  middleware: requireMember,
  tags: ["events"],
  summary: "The attendance roster restricted to authorized managers or the caller's rehearsal section.",
  request: { params: eventIdParams },
  responses: {
    200: jsonResponse(
      "Attendance records; null status means not recorded.",
      z
        .object({
          canEdit: z.boolean(),
          members: z.array(
            z.object({
              userId: z.string(),
              name: z.string(),
              voice: z.enum(VOICES).nullable(),
              status: AttendanceStatusSchema.nullable(),
              recordedAt: instant().nullable(),
              selfReported: z.boolean()
            })
          )
        })
        .openapi("EventAttendanceRoster")
    ),
    401: errorResponses[401],
    404: errorResponses[404]
  }
})

const recordRoute = createRoute({
  method: "post",
  path: "/events/{eventId}/attendance",
  operationId: "recordEventAttendance",
  middleware: requireMember,
  tags: ["events"],
  summary: "Record or correct the caller's own attendance, or a managed member's attendance.",
  request: {
    params: eventIdParams,
    ...jsonBody(
      z
        .discriminatedUnion("kind", [
          z.object({ kind: z.literal("self"), status: z.enum(["Present", "Absent"]) }),
          z.object({ kind: z.literal("management"), subjectId: z.string().min(1), status: AttendanceStatusSchema })
        ])
        .openapi("EventAttendanceInput")
    )
  },
  responses: {
    200: jsonResponse(
      "The record as saved.",
      z
        .object({ status: AttendanceStatusSchema, recordedAt: instant(), selfReported: z.boolean() })
        .openapi("EventAttendanceSaved")
    ),
    ...commandFailures
  }
})

export const eventAttendanceRouter = createRouter()
  .openapi(
    rosterRoute,
    async (c) => {
      const view = await getAttendanceRoster(
        eventsAccess(c.var.services.database, c.var.actor),
        c.req.valid("param").eventId
      )
      if (!view) return notFound(c)
      return c.json(
        {
          canEdit: view.canEdit,
          members: view.members.map((member) => ({
            ...member,
            recordedAt: member.recordedAt ? iso(member.recordedAt) : null
          }))
        },
        200
      )
    },
    validationHook({ invalidParams: notFound })
  )
  .openapi(recordRoute, async (c) => {
    const result = await recordAttendance(eventsAccess(c.var.services.database, c.var.actor), {
      eventId: c.req.valid("param").eventId,
      input: c.req.valid("json")
    })
    if (!result.success) return domainError(c, result.error)
    return c.json({ ...result.data, recordedAt: iso(result.data.recordedAt) }, 200)
  })
